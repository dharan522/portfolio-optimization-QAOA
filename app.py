from flask import Flask, render_template, request, jsonify
import numpy as np
import json
import time
import traceback

app = Flask(__name__)

# ─────────────────────────────────────────────
#  DATA LAYER  – synthetic market data
# ─────────────────────────────────────────────
ASSETS = [
    {"ticker": "AAPL", "name": "Apple Inc.",       "sector": "Technology"},
    {"ticker": "MSFT", "name": "Microsoft Corp.",  "sector": "Technology"},
    {"ticker": "GOOGL","name": "Alphabet Inc.",    "sector": "Technology"},
    {"ticker": "AMZN", "name": "Amazon.com",       "sector": "Consumer"},
    {"ticker": "TSLA", "name": "Tesla Inc.",       "sector": "Automotive"},
    {"ticker": "JPM",  "name": "JPMorgan Chase",  "sector": "Finance"},
    {"ticker": "GS",   "name": "Goldman Sachs",   "sector": "Finance"},
    {"ticker": "XOM",  "name": "ExxonMobil",      "sector": "Energy"},
    {"ticker": "JNJ",  "name": "Johnson & Johnson","sector": "Healthcare"},
    {"ticker": "PFE",  "name": "Pfizer Inc.",     "sector": "Healthcare"},
]

np.random.seed(42)
n = len(ASSETS)

# Synthetic expected returns (annualised)
MU = np.array([0.18, 0.16, 0.14, 0.20, 0.30, 0.10, 0.12, 0.08, 0.09, 0.11])

# Synthetic covariance matrix (positive-definite)
_A = np.random.randn(n, n) * 0.05
SIGMA = _A @ _A.T + np.diag([0.04, 0.035, 0.03, 0.05, 0.09, 0.02, 0.025, 0.015, 0.018, 0.022])


# ─────────────────────────────────────────────
#  CLASSICAL OPTIMIZER  (Markowitz + multi-obj)
# ─────────────────────────────────────────────
def classical_optimize(risk_aversion: float, budget: float,
                       max_assets: int, max_risk: float,
                       min_return: float, transaction_cost: float,
                       n_assets: int):
    """
    Solves the multi-objective portfolio problem via convex relaxation
    using gradient-projected gradient descent on the Lagrangian.
    Returns weights, metrics, convergence history.
    """
    from scipy.optimize import minimize

    mu    = MU[:n_assets]
    sigma = SIGMA[:n_assets, :n_assets]
    labels = [a["ticker"] for a in ASSETS[:n_assets]]

    # Penalty weights for constraints
    lambda_budget = 50.0
    lambda_card   = 30.0
    lambda_risk   = 40.0
    lambda_ret    = 40.0

    convergence = []
    iteration_counter = [0]

    def objective(w):
        ret  = float(mu @ w)
        risk = float(w @ sigma @ w)
        div  = -float(np.sum(w ** 2))          # diversification (neg HHI)

        # Penalty terms
        p_budget = lambda_budget * (np.sum(w) - budget) ** 2
        p_card   = lambda_card   * max(0, np.sum(w > 0.01) - max_assets) ** 2
        p_risk   = lambda_risk   * max(0, risk - max_risk ** 2) ** 2
        p_ret    = lambda_ret    * max(0, min_return - ret)    ** 2
        tc       = transaction_cost * np.sum(np.abs(w))

        loss = risk_aversion * risk - (1 - risk_aversion) * ret + 0.1 * div \
               + p_budget + p_card + p_risk + p_ret + tc

        iteration_counter[0] += 1
        if iteration_counter[0] % 5 == 0:
            convergence.append({
                "iter": iteration_counter[0],
                "loss": round(float(loss), 6),
                "ret":  round(ret, 4),
                "risk": round(float(risk ** 0.5), 4),
            })
        return loss

    bounds = [(0, 1)] * n_assets
    w0 = np.ones(n_assets) / n_assets

    t0 = time.time()
    res = minimize(objective, w0, method="SLSQP", bounds=bounds,
                   options={"maxiter": 500, "ftol": 1e-9})
    elapsed = time.time() - t0

    w = np.clip(res.x, 0, 1)
    w[w < 0.01] = 0
    if w.sum() > 0:
        w /= w.sum()

    ret  = float(mu @ w)
    risk = float((w @ sigma @ w) ** 0.5)
    sharpe = ret / risk if risk > 0 else 0
    div_score = 1 - float(np.sum(w ** 2))

    return {
        "weights":     {labels[i]: round(float(w[i]), 4) for i in range(n_assets) if w[i] > 0.001},
        "return":      round(ret, 4),
        "risk":        round(risk, 4),
        "sharpe":      round(sharpe, 4),
        "diversification": round(div_score, 4),
        "n_assets_used": int(np.sum(w > 0.001)),
        "convergence": convergence,
        "time_sec":    round(elapsed, 3),
        "iterations":  iteration_counter[0],
        "success":     bool(res.success),
    }


# ─────────────────────────────────────────────
#  QUBO FORMULATION HELPER
# ─────────────────────────────────────────────
def build_qubo(n_assets: int, risk_aversion: float,
               max_assets: int, max_risk: float, budget: float):
    """
    Constructs Q matrix for the QUBO:
        min  w^T Q w
    Binary variables x_i ∈ {0,1} representing asset inclusion.
    Weights are fixed equal-weight within selected assets.
    """
    mu    = MU[:n_assets]
    sigma = SIGMA[:n_assets, :n_assets]

    # Expected weight per selected asset (1/k approximation)
    k = max_assets
    w_scale = 1.0 / k

    Q = np.zeros((n_assets, n_assets))

    # Risk term
    for i in range(n_assets):
        for j in range(n_assets):
            Q[i, j] += risk_aversion * w_scale**2 * sigma[i, j]

    # Return term (diagonal)
    for i in range(n_assets):
        Q[i, i] -= (1 - risk_aversion) * w_scale * mu[i]

    # Cardinality penalty: (sum x_i - k)^2
    lam = 5.0
    for i in range(n_assets):
        Q[i, i] += lam * (1 - 2 * k)
        for j in range(n_assets):
            if i != j:
                Q[i, j] += lam

    # Symmetrise
    Q = (Q + Q.T) / 2
    return Q


def qubo_to_ising(Q):
    """Convert QUBO to Ising h, J via x_i = (1 + z_i)/2 substitution."""
    n = Q.shape[0]
    J = np.zeros((n, n))
    h = np.zeros(n)
    offset = 0.0

    for i in range(n):
        for j in range(i + 1, n):
            J[i, j] = Q[i, j] / 4
        h[i] = Q[i, i] / 2 + sum(Q[i, j] / 4 for j in range(n) if j != i)
        offset += Q[i, i] / 4

    return h, J, offset


# ─────────────────────────────────────────────
#  HYBRID QUANTUM-CLASSICAL (VQE / QAOA-STYLE)
#  Using PennyLane CPU simulator
# ─────────────────────────────────────────────
def quantum_hybrid_optimize(risk_aversion: float, budget: float,
                             max_assets: int, max_risk: float,
                             min_return: float, transaction_cost: float,
                             n_assets: int, n_layers: int = 2):
    """
    Implements a QAOA-inspired variational circuit.
    The cost Hamiltonian encodes the QUBO objective.
    Classical ADAM optimizer drives parameter updates.
    """
    try:
        import pennylane as qml
        from pennylane import numpy as pnp
    except ImportError:
        return {"error": "PennyLane not available"}

    mu    = MU[:n_assets]
    sigma = SIGMA[:n_assets, :n_assets]
    labels = [a["ticker"] for a in ASSETS[:n_assets]]

    Q = build_qubo(n_assets, risk_aversion, max_assets, max_risk, budget)
    h_ising, J_ising, offset = qubo_to_ising(Q)

    # Build Ising Hamiltonian coefficients for PennyLane
    coeffs = []
    ops    = []

    for i in range(n_assets):
        if abs(h_ising[i]) > 1e-8:
            coeffs.append(h_ising[i])
            ops.append(qml.PauliZ(i))

    for i in range(n_assets):
        for j in range(i + 1, n_assets):
            if abs(J_ising[i, j]) > 1e-8:
                coeffs.append(J_ising[i, j])
                ops.append(qml.PauliZ(i) @ qml.PauliZ(j))

    if not coeffs:
        coeffs = [1.0]
        ops    = [qml.PauliZ(0)]

    H_cost = qml.Hamiltonian(coeffs, ops)

    dev = qml.device("default.qubit", wires=n_assets)

    @qml.qnode(dev)
    def qaoa_circuit(gammas, betas):
        # Initial superposition
        for i in range(n_assets):
            qml.Hadamard(wires=i)

        for layer in range(n_layers):
            # Cost unitary
            for i in range(n_assets):
                qml.RZ(2 * gammas[layer] * h_ising[i], wires=i)
            for i in range(n_assets):
                for j in range(i + 1, n_assets):
                    if abs(J_ising[i, j]) > 1e-8:
                        qml.CNOT(wires=[i, j])
                        qml.RZ(2 * gammas[layer] * J_ising[i, j], wires=j)
                        qml.CNOT(wires=[i, j])

            # Mixer unitary
            for i in range(n_assets):
                qml.RX(2 * betas[layer], wires=i)

        return qml.expval(H_cost)

    # ── Classical optimisation loop (ADAM) ──
    gammas = pnp.array(np.random.uniform(0, np.pi, n_layers), requires_grad=True)
    betas  = pnp.array(np.random.uniform(0, np.pi, n_layers), requires_grad=True)

    opt = qml.AdamOptimizer(stepsize=0.1)
    convergence = []
    n_steps = 60
    t0 = time.time()

    for step in range(n_steps):
        (gammas, betas), cost = opt.step_and_cost(
            lambda g, b: qaoa_circuit(g, b), gammas, betas
        )
        if step % 5 == 0:
            convergence.append({
                "iter": step,
                "loss": round(float(cost), 6),
            })

    elapsed = time.time() - t0

    # ── Sample final state to extract binary solution ──
    @qml.qnode(dev)
    def sample_circuit(gammas, betas):
        for i in range(n_assets):
            qml.Hadamard(wires=i)
        for layer in range(n_layers):
            for i in range(n_assets):
                qml.RZ(2 * gammas[layer] * h_ising[i], wires=i)
            for i in range(n_assets):
                for j in range(i + 1, n_assets):
                    if abs(J_ising[i, j]) > 1e-8:
                        qml.CNOT(wires=[i, j])
                        qml.RZ(2 * gammas[layer] * J_ising[i, j], wires=j)
                        qml.CNOT(wires=[i, j])
            for i in range(n_assets):
                qml.RX(2 * betas[layer], wires=i)
        return [qml.expval(qml.PauliZ(i)) for i in range(n_assets)]

    z_vals = sample_circuit(gammas, betas)
    # Convert <Z> expectation → binary selection
    x_binary = np.array([(1 - float(z)) / 2 for z in z_vals])
    x_binary = (x_binary > 0.5).astype(float)

    # Equal-weight among selected assets
    selected = np.where(x_binary > 0)[0]
    if len(selected) == 0:
        selected = np.argsort(mu)[-max_assets:]

    w = np.zeros(n_assets)
    w[selected] = 1.0 / len(selected)

    ret  = float(mu @ w)
    risk = float((w @ sigma @ w) ** 0.5)
    sharpe = ret / risk if risk > 0 else 0
    div_score = 1 - float(np.sum(w ** 2))

    # Circuit depth / gate count
    try:
        circuit_info = qml.specs(qaoa_circuit)(gammas, betas)
        if hasattr(circuit_info, 'get'):
            depth = circuit_info.get("depth", "N/A")
            gates = circuit_info.get("num_operations", "N/A")
        else:
            depth = getattr(circuit_info, 'depth', 'N/A')
            gates = getattr(circuit_info, 'num_operations', 'N/A')
    except Exception:
        depth, gates = "N/A", "N/A"

    return {
        "weights":     {labels[i]: round(float(w[i]), 4) for i in range(n_assets) if w[i] > 0.001},
        "return":      round(ret, 4),
        "risk":        round(risk, 4),
        "sharpe":      round(sharpe, 4),
        "diversification": round(div_score, 4),
        "n_assets_used": int(np.sum(w > 0.001)),
        "convergence": convergence,
        "time_sec":    round(elapsed, 3),
        "iterations":  n_steps,
        "n_qubits":    n_assets,
        "n_layers":    n_layers,
        "circuit_depth": depth,
        "gate_count":    gates,
        "final_cost":    round(float(convergence[-1]["loss"]) if convergence else 0, 6),
        "qubo_matrix":   Q.tolist(),
        "ising_h":       h_ising.tolist(),
        "ising_J":       J_ising.tolist(),
    }


# ─────────────────────────────────────────────
#  EFFICIENT FRONTIER
# ─────────────────────────────────────────────
def compute_efficient_frontier(n_assets: int, n_points: int = 30):
    from scipy.optimize import minimize

    mu    = MU[:n_assets]
    sigma = SIGMA[:n_assets, :n_assets]
    points = []

    for target_ret in np.linspace(mu.min(), mu.max(), n_points):
        def neg_sharpe(w):
            r = mu @ w
            v = w @ sigma @ w
            return v  # minimise variance

        constraints = [
            {"type": "eq", "fun": lambda w: np.sum(w) - 1},
            {"type": "eq", "fun": lambda w, r=target_ret: mu @ w - r},
        ]
        bounds = [(0, 1)] * n_assets
        w0 = np.ones(n_assets) / n_assets
        res = minimize(neg_sharpe, w0, method="SLSQP",
                       bounds=bounds, constraints=constraints,
                       options={"maxiter": 300, "ftol": 1e-9})
        if res.success:
            w = res.x
            r = float(mu @ w)
            v = float((w @ sigma @ w) ** 0.5)
            points.append({"return": round(r, 4), "risk": round(v, 4),
                           "sharpe": round(r / v if v > 0 else 0, 4)})
    return points


# ─────────────────────────────────────────────
#  ROUTES
# ─────────────────────────────────────────────
@app.route("/")
def index():
    return render_template("index.html", assets=ASSETS)


@app.route("/api/assets")
def api_assets():
    return jsonify({"assets": ASSETS, "mu": MU.tolist(),
                    "sigma": SIGMA.tolist()})


@app.route("/api/optimize", methods=["POST"])
def api_optimize():
    data = request.get_json()
    params = {
        "risk_aversion":    float(data.get("risk_aversion", 0.5)),
        "budget":           float(data.get("budget", 1.0)),
        "max_assets":       int(data.get("max_assets", 5)),
        "max_risk":         float(data.get("max_risk", 0.3)),
        "min_return":       float(data.get("min_return", 0.05)),
        "transaction_cost": float(data.get("transaction_cost", 0.001)),
        "n_assets":         int(data.get("n_assets", 6)),
    }
    method = data.get("method", "classical")

    try:
        if method == "classical":
            result = classical_optimize(**params)
        elif method == "quantum":
            result = quantum_hybrid_optimize(**params, n_layers=int(data.get("n_layers", 2)))
        else:
            return jsonify({"error": "Unknown method"}), 400

        result["method"] = method
        return jsonify(result)
    except Exception as e:
        return jsonify({"error": str(e), "trace": traceback.format_exc()}), 500


@app.route("/api/frontier")
def api_frontier():
    n_assets = int(request.args.get("n_assets", 6))
    frontier = compute_efficient_frontier(n_assets)
    return jsonify({"frontier": frontier})


@app.route("/api/qubo")
def api_qubo():
    n_assets = int(request.args.get("n_assets", 6))
    ra       = float(request.args.get("risk_aversion", 0.5))
    k        = int(request.args.get("max_assets", 4))
    Q = build_qubo(n_assets, ra, k, 0.3, 1.0)
    h, J, off = qubo_to_ising(Q)
    return jsonify({"Q": Q.tolist(), "h": h.tolist(),
                    "J": J.tolist(), "offset": off,
                    "labels": [a["ticker"] for a in ASSETS[:n_assets]]})


@app.route("/api/compare", methods=["POST"])
def api_compare():
    """Run both methods and return comparison."""
    data = request.get_json()
    params = {
        "risk_aversion":    float(data.get("risk_aversion", 0.5)),
        "budget":           1.0,
        "max_assets":       int(data.get("max_assets", 4)),
        "max_risk":         float(data.get("max_risk", 0.25)),
        "min_return":       float(data.get("min_return", 0.08)),
        "transaction_cost": 0.001,
        "n_assets":         int(data.get("n_assets", 6)),
    }
    classical = classical_optimize(**params)
    quantum   = quantum_hybrid_optimize(**params, n_layers=2)

    metrics = {
        "classical": {k: classical[k] for k in ["return","risk","sharpe","diversification","time_sec","n_assets_used"]},
        "quantum":   {k: quantum[k]   for k in ["return","risk","sharpe","diversification","time_sec","n_assets_used"]},
    }
    metrics["advantage_analysis"] = {
        "return_delta":  round(quantum["return"] - classical["return"], 4),
        "risk_delta":    round(quantum["risk"]   - classical["risk"],   4),
        "sharpe_delta":  round(quantum["sharpe"] - classical["sharpe"], 4),
        "time_ratio":    round(quantum["time_sec"] / max(classical["time_sec"], 0.001), 2),
        "quantum_advantage": quantum["sharpe"] > classical["sharpe"],
    }
    return jsonify({"classical": classical, "quantum": quantum, "metrics": metrics})


if __name__ == "__main__":
    app.run(debug=True, use_reloader=False, port=5000)

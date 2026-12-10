# Runs

One file per run of the runner (`scripts/run-task.sh`, task 6c): `<task id>/<UTC start time>.json`, written for every
run, pass or fail. Fixed fields only: start and end time, each step with its result, engine cost (full precision) and model, fix loops, the
total cost, the PR number, the head commit, the merge-gate result, the engine and its image id. No token, key, engine
text or error message is ever written here. Commit them when you like; nothing reads them yet (6e will).

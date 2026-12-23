"""Exercise concurrent inserts and lost acknowledgements on a disposable database."""

import json
from concurrent.futures import ThreadPoolExecutor
from subprocess import check_output
from threading import Barrier
from uuid import uuid4


def race(same_event: bool) -> list[dict]:
    device = uuid4()
    event = uuid4()
    start = Barrier(2, timeout=10)

    def rpc(index: int) -> dict:
        event_id = event if same_event or index == 0 else uuid4()
        query = (
            f"select public.report_crime(-23.55,-46.63,'furto','{device}','{event_id}')"
        )
        start.wait()
        return json.loads(
            check_output(
                [
                    "psql",
                    "-XAtq",
                    "-v",
                    "ON_ERROR_STOP=1",
                    "-c",
                    "set role anon",
                    "-c",
                    query,
                ],
                text=True,
                timeout=15,
            )
        )

    with ThreadPoolExecutor(max_workers=2) as pool:
        return list(pool.map(rpc, range(2)))


if __name__ == "__main__":
    separate = race(False)
    assert sorted(r.get("error", "ok") for r in separate) == ["ok", "rate_limited"], (
        separate
    )
    repeated = race(True)
    assert all(r["ok"] for r in repeated), repeated
    assert repeated[0]["id"] == repeated[1]["id"], repeated
    assert sum(bool(r.get("duplicate")) for r in repeated) == 1, repeated
    print("concurrent reports and retries ok")

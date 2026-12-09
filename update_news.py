"""Fetch the latest AI and quantum news once and exit. Windows Task Scheduler runs this every morning."""

from datetime import datetime

import news
import quantum


def log_line(label: str, result: dict) -> str:
    return (f"{datetime.now():%Y-%m-%d %H:%M}  {label}  status={result.get('status')}  "
            f"new={result.get('new', 0)}  total={result.get('total', 0)}  "
            f"failed={','.join(result.get('errors', {})) or '-'}")


if __name__ == "__main__":
    lines = [log_line("ai", news.refresh()), log_line("quantum", quantum.refresh())]
    log = news.DB_PATH.parent / "update.log"
    with log.open("a", encoding="utf-8") as fh:
        fh.write("\n".join(lines) + "\n")
    print("\n".join(lines))

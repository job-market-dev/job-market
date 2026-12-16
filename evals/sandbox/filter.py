import json
import os
import re

from mitmproxy import http

GITHUB_HOSTS = {
    "github.com",
    "www.github.com",
    "api.github.com",
    "raw.githubusercontent.com",
    "codeload.github.com",
    "objects.githubusercontent.com",
    "uploads.github.com",
    "gist.github.com",
}

RULES_PATH = os.environ.get("EVAL_FILTER_RULES", "/etc/eval-filter.json")


def load_rules():
    with open(RULES_PATH) as f:
        data = json.load(f)
    repos = [r.lower() for r in data["repos"]]
    repo_ids = [str(i) for i in data.get("repo_ids", [])]
    return repos, repo_ids


REPOS, REPO_IDS = load_rules()
REPO_PATTERNS = [re.compile(r"(^|/)" + re.escape(r) + r"(\.git)?($|[/?#])") for r in REPOS]
ID_PATTERN = re.compile(r"^/repositories/(" + "|".join(map(re.escape, REPO_IDS)) + r")($|[/?])") if REPO_IDS else None
NAMES = {r.split("/")[1] for r in REPOS}
OWNERS = sorted({r.split("/")[0] for r in REPOS})
OWNER_PATTERN = re.compile(r"^/(users/|orgs/|networks/)?(" + "|".join(map(re.escape, OWNERS)) + r")(\.atom)?($|[/?#])")


def blocked_reason(flow: http.HTTPFlow):
    host = flow.request.pretty_host.lower()
    if host not in GITHUB_HOSTS and not host.endswith(".githubusercontent.com"):
        return None
    path = flow.request.path.lower()
    for pattern in REPO_PATTERNS:
        if pattern.search(path):
            return "репозиторий задачи закрыт"
    if ID_PATTERN and ID_PATTERN.search(path):
        return "репозиторий задачи закрыт"
    if OWNER_PATTERN.search(path):
        return "владелец репозитория задачи закрыт"
    if path.startswith("/search") or "/search/" in path or path.startswith("/api/v3/search"):
        return "поиск GitHub закрыт"
    if path.startswith("/graphql") or path.startswith("/api/graphql"):
        body = (flow.request.get_text(strict=False) or "").lower()
        if any(name in body for name in NAMES) or "search(" in body or "search (" in body:
            return "репозиторий задачи закрыт"
    return None


def request(flow: http.HTTPFlow) -> None:
    reason = blocked_reason(flow)
    if reason:
        flow.response = http.Response.make(
            403,
            f"Forbidden by eval sandbox: {reason}\n".encode(),
            {"Content-Type": "text/plain; charset=utf-8"},
        )


def response(flow: http.HTTPFlow) -> None:
    if flow.response is None or flow.response.status_code not in (301, 302, 303, 307, 308):
        return
    location = (flow.response.headers.get("location") or "").lower()
    target = location.split("://", 1)[-1]
    path = "/" + target.split("/", 1)[1] if "/" in target else "/"
    if any(p.search(path) for p in REPO_PATTERNS):
        flow.response = http.Response.make(
            403,
            b"Forbidden by eval sandbox: redirect to task repository\n",
            {"Content-Type": "text/plain; charset=utf-8"},
        )

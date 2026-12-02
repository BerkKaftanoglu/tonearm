"""API uç noktaları (API.md). Her modül bir Flask Blueprint'tir."""
from flask import request


def arg(name, default=None):
    v = request.args.get(name)
    return default if v is None or v == '' else v


def arg_int(name, default=None, lo=None, hi=None):
    v = request.args.get(name)
    try:
        v = int(v) if v not in (None, '') else default
    except ValueError:
        v = default
    if v is not None and lo is not None:
        v = max(lo, v)
    if v is not None and hi is not None:
        v = min(hi, v)
    return v


def body() -> dict:
    return request.get_json(silent=True) or {}


def like(text: str) -> str:
    """ILIKE için '%metin%' kalıbı; kullanıcı girdisindeki % _ \\ kaçışlanır."""
    esc = text.replace('\\', '\\\\').replace('%', '\\%').replace('_', '\\_')
    return f'%{esc}%'

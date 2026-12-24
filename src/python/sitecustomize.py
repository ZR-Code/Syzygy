# Python loads this because Syzygy puts its folder on PYTHONPATH beside libfaketime.
# Under libfaketime some Pythons cannot sleep at all (OSError 22, CPython 3.11+ with
# libfaketime 0.9.10). Such a process starts again without the library: it works,
# runs on real time, and the clock check reports it.
import os
import sys
import time

_RESTORE = "SYZYGY_PYTHON_PRELOAD"


def _report():
    # Tells Syzygy this process is on real time, in case it is gone before anyone looks.
    clock = os.environ.get("SYZYGY_CLOCK")
    if not clock:
        return
    args = list(getattr(sys, "orig_argv", None) or [sys.executable or "python"])
    name = os.path.basename(args[0])
    rest = args[1:]
    while rest:
        arg = rest.pop(0)
        if arg == "-m" and rest:
            name += " -m " + rest[0]
        elif arg.startswith("-") and "c" in arg:
            name += " -c"
        elif arg in ("-W", "-X") and rest:
            rest.pop(0)
            continue
        elif arg.startswith("-"):
            continue
        else:
            name += " " + os.path.basename(arg)
        break
    name = "".join(c if " " <= c <= "~" else "?" for c in name)[:100]
    try:
        with open(clock + ".realtime", "a") as out:
            out.write("%d\tpython\t%s\n" % (os.getpid(), name))
    except Exception:
        pass


def _syzygy():
    saved = os.environ.pop(_RESTORE, None)
    if saved is not None:
        # Started again: give the programs *this* one starts the library back.
        name, _, value = saved.partition("=")
        os.environ[name] = value
        return
    name = "DYLD_INSERT_LIBRARIES" if sys.platform == "darwin" else "LD_PRELOAD"
    loaded = os.environ.get(name, "")
    if "faketime" not in loaded:
        _report()
        return
    try:
        time.sleep(0.000001)
        return
    except OSError:
        pass
    argv = getattr(sys, "orig_argv", None)
    if not argv or not sys.executable:
        return
    env = dict(os.environ)
    env[_RESTORE] = name + "=" + loaded
    rest = [p for p in loaded.replace(" ", ":").split(":") if p and "faketime" not in os.path.basename(p)]
    if rest:
        env[name] = ":".join(rest)
    else:
        del env[name]
    sys.stderr.write("syzygy: this Python (pid %d) cannot run on the virtual clock; it runs on real time\n" % os.getpid())
    sys.stderr.flush()
    _report()
    os.execve(sys.executable, argv, env)


def _next_sitecustomize():
    # Ours must not hide one the project or system already has.
    here = os.path.dirname(os.path.abspath(__file__))
    sys.path[:] = [p for p in sys.path if os.path.abspath(p or ".") != here]
    me = sys.modules.pop("sitecustomize", None)
    try:
        import sitecustomize  # noqa: F401
    except ImportError as error:
        if getattr(error, "name", "sitecustomize") != "sitecustomize":
            raise
        if me is not None:
            sys.modules["sitecustomize"] = me


_syzygy()
_next_sitecustomize()

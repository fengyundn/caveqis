"""Run the calculator in a subprocess owned by the desktop app."""

if __name__ == "__main__":
    from multiprocessing import freeze_support

    freeze_support()

    import sys

    if "--mcp" in sys.argv[1:]:
        from caveqis_mcp import stdio

        all_tools = True if "--all-tools" in sys.argv[1:] else None
        stdio(all_tools=all_tools)
        sys.exit(0)

    from hmac import compare_digest
    import os
    import signal
    import threading
    import time

    from waitress import create_server

    from app import SERVER_OPTIONS, app, register_live_bridge, shutdown_workers, start_warmup, unregister_live_bridge

    def _handle_shutdown(_signum, _frame):
        unregister_live_bridge()
        shutdown_workers()
        os._exit(0)

    for _sig_name in ("SIGTERM", "SIGINT"):
        _sig = getattr(signal, _sig_name, None)
        if _sig is not None:
            try:
                signal.signal(_sig, _handle_shutdown)
            except (OSError, ValueError):
                pass

    token = os.environ.pop("CAVEQIS_DESKTOP_TOKEN")
    port = int(os.environ.pop("CAVEQIS_DESKTOP_PORT"))
    parent_pid = int(os.environ.pop("CAVEQIS_DESKTOP_PARENT"))

    def desktop_request(environ, start_response):
        # /api/live/command and /api/live/status enforce their own loopback + random bearer token authentication.
        if environ.get("PATH_INFO") in ("/api/live/command", "/api/live/status"):
            return app(environ, start_response)
        provided = environ.get("HTTP_X_CAVEQIS_SESSION", "").encode("latin-1")
        if not compare_digest(provided, token.encode("ascii")):
            start_response("403 Forbidden", [("Content-Length", "0")])
            return [b""]
        return app(environ, start_response)

    server = create_server(desktop_request, host="127.0.0.1", port=port, **SERVER_OPTIONS)

    if os.name == "nt":
        import ctypes
        from ctypes import wintypes

        kernel32 = ctypes.WinDLL("kernel32", use_last_error=True)
        kernel32.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
        kernel32.OpenProcess.restype = wintypes.HANDLE
        kernel32.WaitForSingleObject.argtypes = (wintypes.HANDLE, wintypes.DWORD)
        kernel32.WaitForSingleObject.restype = wintypes.DWORD
        parent = kernel32.OpenProcess(0x00100000, False, parent_pid)
        if not parent:
            raise ctypes.WinError(ctypes.get_last_error())

        def wait_for_window_to_close():
            # A blocking read on inherited stdin can stall Windows workers.
            kernel32.WaitForSingleObject(parent, 0xFFFFFFFF)
            unregister_live_bridge()
            shutdown_workers()
            os._exit(0)
    else:
        def wait_for_window_to_close():
            while os.getppid() == parent_pid:
                time.sleep(0.25)
            unregister_live_bridge()
            shutdown_workers()
            os._exit(0)

    register_live_bridge("127.0.0.1", port)
    print("CAVEQIS_READY", flush=True)
    start_warmup()
    threading.Thread(target=wait_for_window_to_close, daemon=True).start()
    server.run()

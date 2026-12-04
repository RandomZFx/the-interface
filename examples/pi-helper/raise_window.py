"""
Bring a hidden window back on top, the way a taskbar does (2026-12).

A Wayland window cannot raise itself. The desktop (labwc) takes the request over the
wlr-foreign-toplevel protocol; the Pi has no small program for it, so this speaks the few
messages needed. Standard library only.
"""
import os
import socket
import struct

# The desktop takes new numbers only in order: the registry, one answer, the seat, the window list, then answers.
DISPLAY, REGISTRY, FIRST_ANSWER, SEAT, MANAGER = 1, 2, 3, 4, 5


def message(target, opcode, body=b""):
    return struct.pack("<II", target, (8 + len(body)) << 16 | opcode) + body


def text(value):
    raw = value.encode() + b"\0"
    return struct.pack("<I", len(raw)) + raw + b"\0" * (-len(raw) % 4)


def read_text(body, at=0):
    size = struct.unpack_from("<I", body, at)[0]
    return body[at + 4:at + 3 + size].decode("utf-8", "replace"), at + 4 + size + (-size % 4)


class Desktop:
    def __init__(self, timeout=3):
        self.sock = socket.socket(socket.AF_UNIX)
        self.sock.settimeout(timeout)
        self.sock.connect(os.path.join(os.environ["XDG_RUNTIME_DIR"], os.environ["WAYLAND_DISPLAY"]))
        self.data, self.globals, self.windows, self.synced, self.next_sync = b"", {}, {}, 0, 0

    def close(self):
        self.sock.close()

    def send(self, *parts):
        self.sock.sendall(b"".join(parts))

    def settle(self):
        """Wait until the desktop has answered everything sent so far."""
        self.next_sync = FIRST_ANSWER if not self.next_sync else max(MANAGER, self.next_sync) + 1
        want = self.next_sync
        self.send(message(DISPLAY, 0, struct.pack("<I", want)))
        while self.synced != want:
            got = self.sock.recv(65536)
            if not got:
                raise OSError("the desktop hung up")
            self.data += got
            while len(self.data) >= 8:
                target, head = struct.unpack_from("<II", self.data)
                size = head >> 16
                if len(self.data) < size:
                    break
                self.event(target, head & 0xFFFF, self.data[8:size])
                self.data = self.data[size:]

    def event(self, target, opcode, body):
        if target == DISPLAY and opcode == 0:
            raise OSError("the desktop refused: " + read_text(body, 8)[0])
        if target == REGISTRY and opcode == 0:
            name = struct.unpack_from("<I", body)[0]
            kind, at = read_text(body, 4)
            self.globals.setdefault(kind, (name, struct.unpack_from("<I", body, at)[0]))
        elif target == MANAGER and opcode == 0:
            self.windows[struct.unpack("<I", body)[0]] = {"title": "", "app": ""}
        elif target in self.windows and opcode in (0, 1):
            self.windows[target]["title" if opcode == 0 else "app"] = read_text(body)[0]
        elif target == self.next_sync and opcode == 0:
            self.synced = target

    def bind(self, kind, as_id):
        name, _ = self.globals[kind]
        self.send(message(REGISTRY, 0, struct.pack("<I", name) + text(kind) + struct.pack("<II", 1, as_id)))

    def look(self):
        self.send(message(DISPLAY, 1, struct.pack("<I", REGISTRY)))
        self.settle()
        self.bind("wl_seat", SEAT)
        self.bind("zwlr_foreign_toplevel_manager_v1", MANAGER)
        self.settle()
        self.settle()
        return self.windows

    def raise_one(self, window):
        self.send(message(window, 3), message(window, 4, struct.pack("<I", SEAT)))  # unset_minimized, activate
        self.settle()


def raise_window(wanted):
    """Raise the first window whose app name `wanted` accepts. False when there is none, or no such desktop."""
    desktop = None
    try:
        desktop = Desktop()
        for window, about in desktop.look().items():
            if wanted(about["app"]):
                desktop.raise_one(window)
                return True
    except (OSError, KeyError, struct.error):
        pass
    finally:
        if desktop:
            desktop.close()
    return False


if __name__ == "__main__":
    found = Desktop()
    for one in found.look().values():
        print(one)

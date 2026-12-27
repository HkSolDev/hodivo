import socket

# The old server's IPv6 route hangs, and Python waits on each IPv6 address before trying IPv4.
_resolve = socket.getaddrinfo


def _ipv4_first(*args, **kwargs):
    return sorted(_resolve(*args, **kwargs), key=lambda answer: answer[0] != socket.AF_INET)


socket.getaddrinfo = _ipv4_first

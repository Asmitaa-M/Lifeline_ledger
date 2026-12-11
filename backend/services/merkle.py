"""Merkle tree over event hashes (domain-separated: 0x00 for leaves, 0x01 for nodes).

A Merkle root proves that a set of records existed unchanged when the root was committed.
It does NOT prove the original data was truthful. Odd nodes are promoted unchanged
(no duplication), which avoids the classic duplicate-leaf ambiguity.
The browser re-implements verify_proof in frontend/src/services/crypto.js.
"""
import hashlib


def _leaf(h_hex: str) -> bytes:
    return hashlib.sha256(b"\x00" + bytes.fromhex(h_hex)).digest()


def _node(l: bytes, r: bytes) -> bytes:
    return hashlib.sha256(b"\x01" + l + r).digest()


def build_levels(leaf_hashes):
    level = [_leaf(h) for h in leaf_hashes]
    levels = [level]
    while len(level) > 1:
        nxt = []
        for i in range(0, len(level), 2):
            nxt.append(_node(level[i], level[i + 1]) if i + 1 < len(level) else level[i])
        level = nxt
        levels.append(level)
    return levels


def merkle_root(leaf_hashes) -> str:
    if not leaf_hashes:
        return "0" * 64
    return build_levels(leaf_hashes)[-1][0].hex()


def merkle_proof(leaf_hashes, index: int):
    """Return list of {hash, side} siblings from leaf to root."""
    levels, proof, idx = build_levels(leaf_hashes), [], index
    for level in levels[:-1]:
        sib = idx ^ 1
        if sib < len(level):
            proof.append({"hash": level[sib].hex(), "side": "right" if sib > idx else "left"})
        idx //= 2
    return proof


def verify_proof(leaf_hex: str, proof, root_hex: str) -> bool:
    cur = _leaf(leaf_hex)
    for step in proof:
        sib = bytes.fromhex(step["hash"])
        cur = _node(cur, sib) if step["side"] == "right" else _node(sib, cur)
    return cur.hex() == root_hex

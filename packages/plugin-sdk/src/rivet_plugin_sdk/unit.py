from typing import Literal

DeclaredUnit = Literal["dollars", "tokens"]


def declare_unit(unit: DeclaredUnit) -> DeclaredUnit:
    if unit not in ("dollars", "tokens"):
        raise ValueError("A provider must declare dollars or tokens.")
    return unit

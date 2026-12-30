"""Unsafe deserialization loaders that Ruff's S301 and S506 miss."""

import _pickle

import cloudpickle
import joblib
import numpy
import torch
import yaml


def load_all(raw: bytes, path: str) -> tuple[object, ...]:
    return (
        yaml.unsafe_load(raw),  # want python-unsafe-deserialization
        yaml.full_load(raw),  # want python-unsafe-deserialization
        list(yaml.load_all(raw)),  # want python-unsafe-deserialization
        _pickle.loads(raw),  # want python-unsafe-deserialization
        cloudpickle.loads(raw),  # want python-unsafe-deserialization
        joblib.load(path),  # want python-unsafe-deserialization
        numpy.load(path, allow_pickle=True),  # want python-unsafe-deserialization
        torch.load(path, weights_only=False),  # want python-unsafe-deserialization
    )

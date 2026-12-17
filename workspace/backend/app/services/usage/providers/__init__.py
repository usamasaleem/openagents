# -*- coding: utf-8 -*-
from __future__ import annotations

from app.services.usage.providers.base import UsageProviderAdapter
from app.services.usage.providers.deepseek import DeepSeekAdapter
from app.services.usage.providers.generic import GenericAdapter
from app.services.usage.providers.openrouter import OpenRouterAdapter

_ADAPTERS: list[UsageProviderAdapter] = [OpenRouterAdapter(), DeepSeekAdapter(), GenericAdapter()]


def adapter_for(provider: str) -> UsageProviderAdapter:
    for adapter in _ADAPTERS:
        if adapter.matches(provider):
            return adapter
    return _ADAPTERS[-1]


__all__ = ["UsageProviderAdapter", "adapter_for"]

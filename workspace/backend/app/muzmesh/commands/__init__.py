# -*- coding: utf-8 -*-
"""Slash commands for agents (Phase 4): permission-checked, audited, never a shell.

``policy.py`` is pure (no database) so every rule is unit-tested on its own.
``router.py`` is the HTTP surface; ``models.py`` is the audit table.
"""

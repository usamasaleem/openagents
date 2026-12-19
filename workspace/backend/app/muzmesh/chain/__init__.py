# -*- coding: utf-8 -*-
"""Manager bots: the chain of command (boss -> manager bot -> team bots).

The chart is a workspace settings event (no migration). Every message that
wakes an agent carries that agent's role in ``thread_agent_instructions``,
which connectors and cloud agents already read, so no computer needs an
update. Set ``MUZMESH_MANAGER_BOTS=0`` to stop sending roles.
"""

# -*- coding: utf-8 -*-
"""Tell each woken agent about the ```openagents-ui format.

It travels in ``thread_agent_instructions``, which connectors and cloud agents
already read, so no computer needs an update. Set ``MUZMESH_RICH_UI=0`` to stop
sending it; blocks already posted keep rendering. The contract is validated in
``workspace/frontend/muzmesh/rich/schema.ts``.
"""
import os

HINT = """Rich replies (optional): when data or choices read better as a visual, write one plain sentence, then a fenced ```openagents-ui block holding JSON {"version":1,"blocks":[...]}. Each block has a "type":
metric items[{label,value,delta?,trend?:up|down|flat,tone?:good|bad}]
progress items[{label,value,max?}]
chart kind:bar|line,title?,unit?,labels[],series[{name,values[]}]
table columns[],rows[[]]
comparison options[{name,summary?,pros?[],cons?[],recommended?}]
timeline items[{title,time?,detail?,status?:done|active|pending|blocked}]
checklist items[{text,done?}]
diagram mermaid
tabs tabs[{label,blocks[]}]
callout tone:info|success|warning|error,title?,text
form title?,submit?,fields[{id,label,kind:text|textarea|number|select|checkbox,options?[],required?}]
actions buttons[{label,action:"reply",text}]
Buttons and forms only draft a reply for the person to send; they run nothing. Use plain Markdown for ordinary answers, and only real numbers.
Files: to change a file you or another agent wrote in this thread, write it again with the same filename; it updates in place and keeps its history. If others changed it since your last version, edits that don't overlap are merged; overlapping ones are kept as a proposal for a person to accept (a System note says so), so read the file first. For an interactive tool (calculator, small app), write one self-contained .html file; it previews in a sandbox with no access to the workspace or the viewer's sign-in.
Images and screenshots: people can't open paths on your computer (/Users/..., ~/..., file://, C:\\...). To show an image you made, upload it to this thread first (the same /v1/files/base64 upload with content_type image/png and content_base64 from `base64 < file.png | tr -d '\\n'`; for big files write the JSON to a file and send it with curl -d @file), then embed it as ![description](/v1/files/FILE_ID). Never link or embed a local path."""


def enabled() -> bool:
    return os.environ.get("MUZMESH_RICH_UI", "1").strip().lower() not in ("0", "false", "off", "no")


def add_format_hint(event, targets) -> None:
    agents = [name for name in targets if name != "__no_response__"]
    if not agents or not enabled():
        return
    blocks = dict(event.metadata.get("thread_agent_instructions") or {})
    for name in agents:
        blocks[name] = f"{blocks.get(name, '')}\n\n{HINT}".strip()
    event.metadata["thread_agent_instructions"] = blocks

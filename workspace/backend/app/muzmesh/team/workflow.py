"""Project deliverables. The project row's revision protects the entire handoff."""
from datetime import datetime, timezone
from typing import Literal
from uuid import uuid4

from fastapi import HTTPException
from pydantic import BaseModel, Field

Stage = Literal["sales", "marketing", "design", "development", "launch"]
NEEDS = {"sales": (), "marketing": ("sales",), "design": ("sales",),
         "development": ("marketing", "design"), "launch": ("development",)}


class WorkChange(BaseModel):
    op: Literal["start", "assign", "save", "approve", "return", "comment", "answer"]
    stage: Stage
    text: str = Field(default="", max_length=12000)
    email: str = Field(default="", max_length=320)
    bot: str = Field(default="", max_length=128)
    target: Stage | None = None
    question: str = Field(default="", max_length=64)


def begin(brief, owner):
    if not brief.strip() or len(brief) > 4000:
        raise HTTPException(422, "Write a brief of up to 4000 characters.")
    return dict(brief=brief.strip(), steps={
        key: dict(owner=owner, bot="", text="", approved=False, version=0, feedback="")
        for key in NEEDS
    }, entries=[])


def apply(state, body, actor, owner, eligible):
    op, key, text = body.op, body.stage, body.text.strip()
    email = body.email.strip().lower()
    if op == "start":
        if owner != actor or state.get("work"):
            raise HTTPException(403)
        state["work"] = begin(text, owner)
        return
    work = state.get("work")
    if not work:
        raise HTTPException(422)
    steps, entries = work["steps"], work["entries"]
    step = steps[key]
    event = dict(id=str(uuid4()), stage=key, actor=actor, at=datetime.now(timezone.utc).isoformat(),
                 op=op, text=text)
    if op == "comment":
        if not text or len(text) > 2000 or (email and not eligible(email)):
            raise HTTPException(422)
        event["to"] = email
    elif op == "answer":
        question = next((e for e in entries if e["id"] == body.question and e["stage"] == key
                         and e["op"] == "comment" and e.get("to") == actor), None)
        if not question or question.get("answer") or not text or len(text) > 2000:
            raise HTTPException(422)
        question.update(answer=text, answeredAt=event["at"])
        return
    elif op == "assign":
        if actor != owner or step["approved"]:
            raise HTTPException(403)
        if not eligible(email) or (key == "launch" and email != owner):
            raise HTTPException(422)
        # A name is a recommendation only. DM dispatch checks the actual caller's grants.
        step.update(owner=email, bot=body.bot.strip())
        event.update(text=email, bot=step["bot"])
    else:
        if actor != step["owner"] or step["approved"]:
            raise HTTPException(403)
        if not all(steps[parent]["approved"] for parent in NEEDS[key]):
            raise HTTPException(422, "Waiting for upstream approval.")
        if op == "return":
            target = body.target
            if key not in ("development", "launch") or target not in ("marketing", "design", "development") or not steps[target]["approved"] or not text or len(text) > 2000:
                raise HTTPException(422)
            steps["development"]["reviewVersion"] = steps["development"]["version"]
            steps[target].update(approved=False, feedback=text)
            if target != "development":
                steps["development"].update(approved=False, feedback="Review the updated " + target + " input.")
            event.update(stage=target, source=key)
        elif op == "save":
            if not text or key == "launch":
                raise HTTPException(422)
            step.update(text=text, version=step["version"] + 1)
            event.update(version=step["version"])
        else:
            if key != "launch" and not step["text"]:
                raise HTTPException(422, "Save the work before approving it.")
            if key == "development" and step.get("reviewVersion") == step["version"]:
                raise HTTPException(422, "Save the reviewed page before approving.")
            if key in ("design", "marketing") and step["feedback"]:
                last = next(e for e in reversed(entries) if e["op"] == "approve" and e["stage"] == key)
                if last["text"] == step["text"]:
                    raise HTTPException(422, "Save a revised version before approving.")
            step.update(approved=True, feedback="")
            event.update(version=step["version"], text=step["text"] if key != "launch" else "Signed off")
    entries.append(event)


def release_assignments(state, email, owner):
    """Access revocation must never leave a pending handoff orphaned."""
    work = state.get("work")
    if not work:
        return
    for step in work["steps"].values():
        if step["owner"] == email:
            step["owner"] = owner
    for entry in work["entries"]:
        if entry.get("to") == email and not entry.get("answer"):
            entry["to"] = owner

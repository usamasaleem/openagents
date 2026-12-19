# Using Projects

Open **Projects** to create a launch project or **Brief the team → Start a team project** to carry over a brief. An existing project owner can add a workflow from **Team**. Guests save to this browser only. Sign in to a shared workspace to collaborate.

1. In **Project access**, add workspace members or read-only viewers. Everyone with access can read saved work, history and discussions.
2. Use **Assign reviewer and bot** on each step. The reviewer owns the decision. A suggested bot receives nothing until someone reviews the message and clicks **Send to bot**. Check the linked reply or open chat. Save text or preview links to share them.
3. Sales approves the audience. Marketing and Design then work in parallel. Use **Discussion** to ask a specific teammate. Their question appears in **Today**. Ready work also appears under its department.
4. Development reviews both approvals and submits the page. Sending work back keeps unaffected approvals and requires another page review, even if its URL is unchanged.
5. The project owner signs off. Publishing remains separate.

The signed-in workflow uses the existing Team project record and revision checks. No schema changes are required. Projects refresh on focus and every ten seconds while visible. The first workflow supports a registration page launch. The experiment below describes further ideas.

## Original design experiment

Design experiment for the local OpenAgents workspace. Open **Projects → Try the demo** in development. Select **Start over** to begin with Sales. Sample people and bot outputs live in a single tab. Reloading resets the demonstration.

## Pick the smallest useful interaction

| Need | Starting point | What survives |
|---|---|---|
| Ask one bot for help | Direct chat | A private draft until someone explicitly shares it |
| Discuss something with colleagues | Conversation | The conversation, with an option to turn a decision into work |
| Produce one shared result | Brief the team | A project with an owner, audience, due date, outputs and approval rules |
| Check what needs attention | Today | Questions for me, work to review and blocked handoffs |
| Manage a department | Departments | That team's people, bots, playbook and assignments across projects |

## One project, several perspectives

A lead briefs the team once. Before starting, they see the suggested departments, participating people and bots, the context each bot will receive, and who can approve each output. They can remove anyone or change the plan. A one-person request skips this step.

In the Relay Live example, Sales chooses an audience. Marketing and Design independently prepare copy and artwork. A question about the artwork reaches one person and stays with that version of the work. No bot runs on an ordinary comment. Approving both inputs releases the page build. Development reviews the combined preview and passes it to the lead. A copy revision keeps the artwork approved, invalidates the dependent build and records why. Sign-off and public release are separate actions.

## What to test next

Have two teammates try the same brief in a group conversation and in the project demo. Ask each to find their next action, identify the approved version, send one item back, and explain who can publish. Compare time, missed handoffs and questions that required reading an entire conversation.

## Before a live pilot

Reuse explicit Team project access and the existing delegation and thread controls. Project membership must never imply authority to use another person's computer. Check thread visibility before sharing anything. Keep private drafts out of project context. Store reviewer assignments, approved versions and dependency changes on the server, with conflict checks for concurrent edits. A bot reply indicates delivery, never human approval. Show a blocked state and let an owner retry or reassign when a bot is unavailable. Test with independent accounts and an offline bot before enabling real work.

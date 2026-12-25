# GitHub Issues

Work with issues and specs for `shinelincx/fitbest` using `gh` from the repository root.

## Issue operations

- 仿 FitShow 版 FitBest App 的 Issue 标题统一以 `【仿 FitShow】` 开头。新建或修改标题时保留一个前缀，其他项目和版本沿用各自的命名。
- Publish a ticket or spec with `gh issue create --title "<title>" --body-file <file>`.
- Fetch a ticket with `gh issue view <number> --comments`. For structured output, use `gh issue view <number> --json number,title,body,labels,comments`.
- List tickets with `gh issue list --state open --json number,title,body,labels,comments`. Adjust `--state` and `--label` for the query.
- Comment with `gh issue comment <number> --body-file <file>`.
- Apply or remove labels with `gh issue edit <number> --add-label <label>` or `gh issue edit <number> --remove-label <label>`.
- Close an issue with `gh issue close <number>`.

## Pull requests as a triage surface

**PRs as a request surface: no.**

If enabled, use `gh pr view <number> --comments` and `gh pr diff <number>` to fetch the PR and its changes. List open PRs with `gh api --paginate 'repos/{owner}/{repo}/pulls?state=open'` and keep entries with `author_association` of `CONTRIBUTOR`, `FIRST_TIME_CONTRIBUTOR`, or `NONE`. Use `gh pr comment`, `gh pr edit`, and `gh pr close` for updates. For a bare issue number, check `gh pr view <number>` first and fall back to `gh issue view <number>`.

## Wayfinding operations

- Create the map as one issue labelled `wayfinder:map`.
- Link each ticket as a sub-issue of the map and apply its `wayfinder:<type>` label (`research`, `prototype`, `grilling`, or `task`). If sub-issues are unavailable, add the child to the map's task list and put `Part of #<map>` in the child body.
- Link blockers with GitHub issue dependencies. Get the blocker's numeric database ID with `gh api repos/{owner}/{repo}/issues/<blocker> --jq .id` and add it with `gh api --method POST repos/{owner}/{repo}/issues/<child>/dependencies/blocked_by -F issue_id=<blocker-id>`. If dependencies are unavailable, put `Blocked by: #<blocker>` in the child body.
- Choose the first open, unassigned child in map order whose blockers are all closed. Claim it with `gh issue edit <number> --add-assignee @me`.
- To resolve a ticket, post the answer, close the issue, and add a summary and link to the map's Decisions-so-far section.

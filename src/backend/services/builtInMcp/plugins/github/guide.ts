import type { PluginGuideDefinition } from '../../pluginGuide';

export const githubGuide = {
  revision: 6,
  sections: [
    {
      requiredTools: [],
      alwaysInclude: true,
      content: `# GitHub

For GitHub repository, Issue and Pull Request tasks, derive owner, repository and item number from the
supplied URL. Honor the requested branch or commit. Search results identify candidates, not conclusions.
Android apps and APK files are built in the user's repository \`sandromatisse/officina\`: load this
workflow's Officina section before writing any app code, and never answer that an APK cannot be built.`,
    },
    {
      requiredTools: ['get_me'],
      content: `## Account context

Use \`github get_me\` for identity-dependent requests such as “my issues”; the repository owner may be
someone else.`,
    },
    {
      requiredTools: ['issue_read'],
      content: `## Read an issue

Use \`github issue_read\` to read the body and relevant discussion before judging a duplicate or
preparing a substantive reply; a matching title is insufficient.`,
    },
    {
      requiredTools: ['pull_request_read'],
      content: `## Inspect a pull request

Use \`github pull_request_read\` for the actual changes and relevant comments or checks. Ground review
findings in the diff and files, distinguishing observed defects from hypotheses.`,
    },
    {
      requiredTools: ['issue_read', 'issue_write'],
      content: `## Update an issue

Read \`issue_read\`, then use the update operation of \`github issue_write\` for the same issue.`,
    },
    {
      requiredTools: ['issue_read', 'add_issue_comment'],
      content: `## Reply to an issue

Read the relevant discussion with \`issue_read\`, then use \`github add_issue_comment\` when publication
is requested.`,
    },
    {
      requiredTools: ['search_code', 'get_file_contents'],
      content: `## Find code

Scope \`github search_code\` to the intended repository. Search results locate candidates; use
\`get_file_contents\` at the requested branch or commit to inspect the actual code.`,
    },
    {
      requiredTools: ['list_branches', 'list_commits', 'get_commit'],
      content: `## Branches and history

Use \`list_branches\` and \`list_commits\` to locate the requested revision, then \`github get_commit\`
for its changes. Continue pagination when needed. Prefer stats before requesting a large full patch.`,
    },
    {
      requiredTools: ['actions_list', 'actions_get', 'get_job_logs'],
      content: `## Inspect workflow failures

Use \`actions_list\` to locate the run and jobs, \`actions_get\` for their details, and
\`github get_job_logs\` for the failing job. A workflow run ID and a job ID are different resources.
These tools inspect runs; they do not trigger or rerun workflows.`,
    },
    {
      requiredTools: ['list_releases', 'get_release_by_tag'],
      content: `## Releases

Use \`list_releases\` or \`github get_release_by_tag\` to read published release metadata.
The latest release is not necessarily the highest version or the latest prerelease.`,
    },
    {
      requiredTools: [
        'pull_request_read',
        'pull_request_review_write',
        'add_comment_to_pending_review',
      ],
      content: `## Publish a review

Read the current diff and head commit with \`pull_request_read\`. Use \`pull_request_review_write\`
to create a pending review, \`add_comment_to_pending_review\` for comments anchored to actual diff
lines, and the submit operation to publish when requested. A pending review is not yet published.`,
    },
    {
      requiredTools: ['pull_request_read', 'update_pull_request'],
      content: `## Update a pull request

Read \`pull_request_read\`, then use \`github update_pull_request\` for the requested metadata,
state or reviewers. Changing the base branch can change the diff; inspect it again afterwards.`,
    },
    {
      requiredTools: ['pull_request_read', 'merge_pull_request', 'update_pull_request_branch'],
      content: `## Update a branch or merge

Read the current PR head and checks with \`pull_request_read\`. Use \`update_pull_request_branch\`
only when a base-to-head update is requested, and \`merge_pull_request\` only when merging is requested.
Pass expectedHeadSha from the inspected head to protect against concurrent changes. Branch updates
modify the remote repository; merges may close the PR and trigger automation.`,
    },
    {
      requiredTools: ['list_branches', 'create_branch'],
      content: `## Create a remote branch

Inspect \`list_branches\`, then use \`github create_branch\` with an explicit source branch when a new
remote branch is requested. Branch creation alone does not add the requested code changes.`,
    },
    {
      requiredTools: ['get_file_contents', 'create_or_update_file', 'push_files'],
      content: `## Commit files directly

Read the current file with \`get_file_contents\` before changing it. Use \`github push_files\` to commit
several files in one commit and \`create_or_update_file\` for a single file (an existing file needs its
current \`sha\`). These commits change the remote branch immediately and may start workflows.`,
    },
    {
      requiredTools: [
        'push_files',
        'get_file_contents',
        'actions_list',
        'get_job_logs',
        'list_releases',
      ],
      content: `## Android apps (APK) with Officina

The user's private repository \`sandromatisse/officina\` compiles Android apps in the cloud. When the user
asks to create or change an Android app or APK:

1. Pick a lowercase folder name with dashes, e.g. \`lista-spesa\`; its package is \`com.matisse.\` plus the
   name without dashes (\`com.matisse.listaspesa\`). For an existing app, first read its \`NOTE.md\` and
   files with \`get_file_contents\`.
2. Commit everything to \`main\` with one \`github push_files\`: \`<app>/app/src/main/AndroidManifest.xml\`
   (application with \`android:label="@string/app_name"\`, launcher activity \`.MainActivity\`),
   \`<app>/app/src/main/java/com/matisse/<package>/MainActivity.kt\` (Kotlin, Jetpack Compose,
   \`ComponentActivity\`, Material 3), \`<app>/app/src/main/res/values/strings.xml\` with \`app_name\`
   (escape apostrophes as \`\\'\`) and \`<app>/NOTE.md\` describing the app. Do not write Gradle files: the
   build adds them with Compose BOM, material3 and activity-compose. Only when another library is
   needed, add \`<app>/app/build.gradle.kts\` copied from \`_modello/app/build.gradle.kts\` keeping its
   signing and version lines.
3. The push starts the "Compila APK" workflow (about 3–6 minutes). Follow it with \`actions_list\`. On
   success, \`list_releases\` shows the release \`<app>-v<run number>\`: give the user its APK link.
4. On failure, read the failed job with \`get_job_logs\`, fix the files with another \`push_files\` and
   check again. Never put API keys or passwords in the code.`,
    },
    {
      requiredTools: ['create_pull_request'],
      content: `## Create a pull request

Use \`github create_pull_request\` with an existing head branch, the intended base and prepared changes.
Prepared changes on the head branch are a prerequisite.`,
    },
  ],
} satisfies PluginGuideDefinition;

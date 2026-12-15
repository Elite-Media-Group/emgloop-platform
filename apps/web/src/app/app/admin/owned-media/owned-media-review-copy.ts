// Owned Media review words: outcome and failure codes in, plain sentences out. Never GitHub's or a model's text.

export const OM_OUTCOMES: Readonly<Record<string, { readonly kind: 'attention' | 'error'; readonly title: string; readonly body: string }>> = {
  REPOSITORY_VERIFIED: { kind: 'attention', title: 'Repository verified.', body: 'GitHub confirmed the App installation belongs to the repository’s owner and can read it. Source review and changes are now possible.' },
  REVIEW_COMPLETED: { kind: 'attention', title: 'Review completed.', body: 'The governed AI review passed Loop’s evidence checks and is shown below.' },
  REVIEW_NOT_PRODUCED: { kind: 'error', title: 'No review was produced.', body: 'The attempt is recorded below with its reason. Nothing was invented in its place.' },
  PROPOSAL_CREATED: { kind: 'attention', title: 'Change proposal created.', body: 'Edit it if needed, then approve the exact change before a draft pull request can be opened.' },
  PROPOSAL_EDITED: { kind: 'attention', title: 'Change saved as a new revision.', body: 'Any earlier approval was cleared. Approve this revision to continue.' },
  PROPOSAL_APPROVED: { kind: 'attention', title: 'Change approved.', body: 'The approval covers exactly this revision, repository and base commit.' },
  PR_OPENED: { kind: 'attention', title: 'Draft pull request opened.', body: 'Loop wrote one commit to a new branch and opened a draft. It does not merge or deploy.' },
  NOT_PERMITTED: { kind: 'error', title: 'You can’t do that here.', body: 'Running reviews and approving changes needs Owner or Admin authority (Integrations update).' },
  NOT_FOUND: { kind: 'error', title: 'Not found.', body: 'That property, review or proposal does not exist in this organization.' },
  SCHEMA_MISSING: { kind: 'error', title: 'Owned Media reviews are not migrated yet.', body: 'The review tables arrive with migration 20261214230000_owned_media_reviews, applied by the Deploy Prisma Migrations workflow.' },
  DATABASE_AUTHORIZATION_REQUIRED: { kind: 'error', title: 'Authorization needed.', body: 'Outside production, confirm that this deploy may write to the database it is connected to (shared with production).' },
  GITHUB_NOT_CONFIGURED: { kind: 'error', title: 'GitHub is not configured on this deploy.', body: 'The GitHub App credentials are missing, so no repository is read or changed.' },
  NO_REPOSITORY: { kind: 'error', title: 'No repository is mapped to this property.', body: 'Record the mapping with the Register Property Repository workflow, then verify it here.' },
  REPOSITORY_NOT_VERIFIED: { kind: 'error', title: 'The repository mapping is not verified.', body: 'Verify the mapping before source review or changes.' },
  REPOSITORY_CHANGED: { kind: 'error', title: 'The repository changed since this was pinned.', body: 'The mapping, repository id or base branch no longer matches. Re-verify and review again.' },
  AI_NOT_ACTIVATED: { kind: 'error', title: 'The AI review task is not activated for this organization.', body: 'The governed runtime must list owned_media.website.review for this organization before a review can run.' },
  PREVIEW_WRITES_DISABLED: { kind: 'error', title: 'Pull requests are not opened from previews.', body: 'A preview shares production data and GitHub access, so opening a pull request is only possible on the production deploy.' },
  STALE_BASE: { kind: 'error', title: 'The base branch moved.', body: 'The change was pinned to an older commit. Re-pin it to the current head (a new revision) and approve again.' },
  STALE_REVISION: { kind: 'error', title: 'This proposal changed since you looked.', body: 'Reload and review the current revision; approvals cover one exact revision.' },
  NOT_CONFIRMED: { kind: 'error', title: 'Approval not confirmed.', body: 'Tick the confirmation to approve this exact change.' },
  CHANGE_INVALID: { kind: 'error', title: 'This change can’t be approved as it stands.', body: 'See the reasons listed; edit the change and try again.' },
};

export const OM_PROBLEMS: Readonly<Record<string, string>> = {
  TITLE_SHAPE: 'The title is empty or too long.',
  BODY_TOO_LONG: 'The description is too long.',
  NO_EDITS: 'There are no edits.',
  TOO_MANY_EDITS: 'Too many edits for one change.',
  TOO_MANY_FILES: 'Too many files for one change.',
  PATH_REFUSED: 'An edit names a path Loop never changes (secrets, workflows, build output or an unsafe path).',
  SECRET_CONTENT: 'An edit contains text that looks like a credential.',
  NO_TEST_EDIT: 'The change has no test or check edit. Add one so the pull request carries its own test.',
  NO_SOURCE_EDIT: 'The change only edits tests.',
  FIND_NOT_FOUND: 'its text to replace is not in the file at the base commit',
  FIND_NOT_UNIQUE: 'its text to replace occurs more than once',
  FILE_MISSING: 'the file does not exist at the base commit',
  FILE_EXISTS: 'it creates a file that already exists',
  NO_CHANGE: 'it changes nothing',
  TOO_LARGE: 'it is too large',
  SECRET_PATH: 'it names a secret-like path',
  EXCLUDED_PATH: 'it names a path Loop never changes',
  PATH_SHAPE: 'its path is not a safe repository path',
};

/** A failure code from the URL, as words. Unknown codes are shown as codes (they are Loop's, never provider text). */
export function outcomeView(raw: string | undefined): { kind: 'attention' | 'error'; title: string; body: string } | null {
  if (!raw || !/^[A-Za-z0-9_:,.-]{1,120}$/.test(raw)) return null;
  const [code, ...problems] = raw.split(':');
  const known = OM_OUTCOMES[code!];
  const detail = problems
    .map((p) => {
      const m = /^EDIT_(\d+)_([A-Z_]+)$/.exec(p);
      return m ? `Edit ${m[1]}: ${OM_PROBLEMS[m[2]!] ?? m[2]}.` : OM_PROBLEMS[p] ?? p;
    })
    .join(' ');
  if (known) return { ...known, body: detail ? `${known.body} ${detail}` : known.body };
  return { kind: 'error', title: 'That did not complete.', body: `Reason: ${code}. ${detail}`.trim() };
}

export function mappingStateText(state: string | null | undefined): string {
  switch (state) {
    case 'VERIFIED':
      return 'Verified';
    case 'FAILED':
      return 'Verification failed';
    case 'REGISTERED':
      return 'Recorded, not verified';
    default:
      return 'No repository mapped';
  }
}

export function proposalStateText(state: string): string {
  switch (state) {
    case 'DRAFT':
      return 'Draft — needs approval';
    case 'APPROVED':
      return 'Approved — ready to open a draft PR';
    case 'OPENING':
      return 'Opening the draft PR';
    case 'PR_OPENED':
      return 'Draft PR opened';
    case 'FAILED':
      return 'Opening failed — approval cleared';
    default:
      return state;
  }
}

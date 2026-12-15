'use server';

// Server actions for Owned Media website reviews.
//
// Every action: the ADMIN workspace, then the session's organization and person -- never an organization from the
// form. The form names only a property key, a review/proposal id, a revision and the hash the person saw. The
// service re-checks `integrations:update` before anything is read from GitHub, spent on AI or written.
//
// Outside production, writing a review or proposal into the (shared) database needs an explicit in-page
// authorization, and opening a pull request is refused outright by the service.

import { redirect } from 'next/navigation';
import { isWebPropertyKey, type OwnedMediaEdit } from '@emgloop/shared';

import { requireWorkspace } from '../workspaces/guard';
import { OWNED_MEDIA_REVIEWS_PATH, ownedMedia, ownedMediaNeedsDatabaseAuthorization } from './owned-media-runtime';

const ID = /^[a-z0-9]{10,40}$/;
const HASH = /^[0-9a-f]{64}$/;
const REC = /^[A-Za-z0-9_.-]{1,40}$/;

function field(form: FormData, name: string): string {
  const v = form.get(name);
  return typeof v === 'string' ? v : '';
}

function back(key: string, outcome: string, anchor = ''): never {
  const safeKey = isWebPropertyKey(key) ? key : '';
  redirect(`${OWNED_MEDIA_REVIEWS_PATH}/${encodeURIComponent(safeKey)}?om=${encodeURIComponent(outcome.slice(0, 120))}${anchor}`);
}

async function principal() {
  const session = await requireWorkspace('ADMIN');
  return { organizationId: session.organizationId, userId: session.userId, name: session.name };
}

function databaseWriteAuthorized(form: FormData): boolean {
  return !ownedMediaNeedsDatabaseAuthorization() || field(form, 'authorizeDatabaseWrite') === 'yes';
}

export async function verifyRepositoryAction(form: FormData): Promise<void> {
  const p = await principal();
  const key = field(form, 'property');
  if (!isWebPropertyKey(key)) back('', 'NOT_FOUND');
  if (!databaseWriteAuthorized(form)) back(key, 'DATABASE_AUTHORIZATION_REQUIRED');
  const result = await ownedMedia(p.organizationId).verifyRepository(p, key);
  back(key, result.ok ? 'REPOSITORY_VERIFIED' : result.failure);
}

export async function runReviewAction(form: FormData): Promise<void> {
  const p = await principal();
  const key = field(form, 'property');
  if (!isWebPropertyKey(key)) back('', 'NOT_FOUND');
  if (!databaseWriteAuthorized(form)) back(key, 'DATABASE_AUTHORIZATION_REQUIRED');
  const result = await ownedMedia(p.organizationId).runReview(p, key);
  back(key, result.ok ? (result.value.produced ? 'REVIEW_COMPLETED' : 'REVIEW_NOT_PRODUCED') : result.failure, '#review');
}

export async function createProposalAction(form: FormData): Promise<void> {
  const p = await principal();
  const key = field(form, 'property');
  const reviewId = field(form, 'review');
  const rec = field(form, 'recommendation');
  if (!ID.test(reviewId) || !REC.test(rec)) back(key, 'NOT_FOUND');
  if (!databaseWriteAuthorized(form)) back(key, 'DATABASE_AUTHORIZATION_REQUIRED');
  const result = await ownedMedia(p.organizationId).createProposal(p, reviewId, rec);
  back(result.ok ? result.value.propertyKey : key, result.ok ? 'PROPOSAL_CREATED' : result.failure, result.ok ? `#proposal-${result.value.proposalId}` : '');
}

/** Edits arrive as edit.<n>.path / .find / .replace, n < 12; a row with an empty path is dropped. */
function editsFrom(form: FormData): OwnedMediaEdit[] {
  const out: OwnedMediaEdit[] = [];
  for (let i = 0; i < 12; i++) {
    const path = field(form, `edit.${i}.path`).trim();
    if (!path || field(form, `edit.${i}.remove`) === 'yes') continue;
    out.push({ path, find: field(form, `edit.${i}.find`).replace(/\r\n/g, '\n'), replace: field(form, `edit.${i}.replace`).replace(/\r\n/g, '\n') });
  }
  return out;
}

export async function editProposalAction(form: FormData): Promise<void> {
  const p = await principal();
  const key = field(form, 'property');
  const id = field(form, 'proposal');
  const revision = Number(field(form, 'revision'));
  if (!ID.test(id) || !Number.isInteger(revision)) back(key, 'NOT_FOUND');
  if (!databaseWriteAuthorized(form)) back(key, 'DATABASE_AUTHORIZATION_REQUIRED');
  const result = await ownedMedia(p.organizationId).editProposal(p, id, revision, {
    title: field(form, 'title').slice(0, 400),
    body: field(form, 'body').replace(/\r\n/g, '\n').slice(0, 12_000),
    edits: editsFrom(form),
    rebase: field(form, 'rebase') === 'yes',
  });
  back(key, result.ok ? 'PROPOSAL_EDITED' : result.failure, `#proposal-${id}`);
}

export async function approveProposalAction(form: FormData): Promise<void> {
  const p = await principal();
  const key = field(form, 'property');
  const id = field(form, 'proposal');
  const revision = Number(field(form, 'revision'));
  const hash = field(form, 'hash');
  if (!ID.test(id) || !Number.isInteger(revision) || !HASH.test(hash)) back(key, 'NOT_FOUND');
  if (!databaseWriteAuthorized(form)) back(key, 'DATABASE_AUTHORIZATION_REQUIRED');
  const result = await ownedMedia(p.organizationId).approveProposal(p, id, revision, hash, field(form, 'confirm') === 'yes');
  back(key, result.ok ? 'PROPOSAL_APPROVED' : [result.failure, ...(result.problems ?? [])].join(':'), `#proposal-${id}`);
}

export async function openPullRequestAction(form: FormData): Promise<void> {
  const p = await principal();
  const key = field(form, 'property');
  const id = field(form, 'proposal');
  const revision = Number(field(form, 'revision'));
  const hash = field(form, 'hash');
  if (!ID.test(id) || !Number.isInteger(revision) || !HASH.test(hash)) back(key, 'NOT_FOUND');
  const result = await ownedMedia(p.organizationId).openPullRequest(p, id, revision, hash);
  back(key, result.ok ? 'PR_OPENED' : [result.failure, ...(result.problems ?? [])].join(':'), `#proposal-${id}`);
}

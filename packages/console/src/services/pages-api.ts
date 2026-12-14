/**
 * Pages API — on the generated, contract-typed client (CF-22 P0/W2).
 *
 * The generated SDK's response types come from the backend's response_model
 * contracts (PageEnvelope/PageListEnvelope), which supersede the hand-written
 * ApiContracts runtime validation this file previously carried: the contract
 * is now enforced server-side (API response schema) and type-checked here.
 * The `{success, data, error}` envelope unwrap + error-throw behavior is kept.
 */
import { Page } from '@/types/builder';
import { isAxiosError } from 'axios';
import {
  pagesGetPages, pagesCreatePageEndpoint, pagesUpdatePageEndpoint,
  pagesUpdatePageLayout, pagesDeletePage, pagesRestorePage,
  pagesPermanentDeletePage, pagesListVersions, pagesCreateManualVersion,
  pagesRollbackToVersion,
} from '@/client';

type Envelope = { success?: boolean; data?: unknown; error?: string | null; message?: string | null };

/** Unwrap the `{success, data}` envelope; throw on `success: false`. */
const unwrap = <T>(raw: unknown, endpointName: string): T => {
  const env = raw as Envelope;
  if (!env || env.success === false) {
    throw new Error(`[${endpointName}] ${env?.error || env?.message || 'API returned success: false'}`);
  }
  return (env.data !== undefined ? env.data : env) as T;
};

type DraftAccount = { tenant: string; user: string };
const draftHeaders = (account?: DraftAccount) => account ? {
  'X-Frontbase-Draft-Account': encodeURIComponent(JSON.stringify([account.tenant, account.user])),
} : undefined;

export const getPages = async (includeDeleted: boolean = false, account?: DraftAccount): Promise<Page[]> => {
  const { data } = await pagesGetPages({ query: { includeDeleted }, ...(account && { headers: draftHeaders(account) }), throwOnError: true });
  return unwrap<Page[]>(data, 'getPages');
};

export const createPage = async (pageData: Omit<Page, 'id' | 'createdAt' | 'updatedAt'>, account?: DraftAccount): Promise<Page> => {
  const { data } = await pagesCreatePageEndpoint({ body: pageData as never, ...(account && { headers: draftHeaders(account) }), throwOnError: true });
  return unwrap<Page>(data, 'createPage');
};

export const updatePage = async (pageId: string, pageData: Partial<Page>, expectedHash?: string, draft?: DraftAccount & { updatedAt: string }): Promise<Page> => {
  if (draft && (!expectedHash || !draft.updatedAt)) throw new Error('Draft revision required.');
  try {
    const { data } = await pagesUpdatePageEndpoint({
      path: { page_id: pageId },
      body: pageData as never,
      headers: expectedHash ? { 'If-Match': '"' + expectedHash + '"', ...draftHeaders(draft),
        ...(draft && { 'X-Frontbase-Draft-Updated': draft.updatedAt }) } : undefined,
      throwOnError: true,
    });
    return unwrap<Page>(data, 'updatePage');
  } catch (error) {
    if (!draft && isAxiosError(error) && error.response?.status === 409) {
      throw new Error(error.response.data?.detail || 'The layout draft changed. Reload before saving.');
    }
    throw error;
  }
};

export const updatePageLayout = async (pageId: string, layoutData: any): Promise<Page> => {
  const { data } = await pagesUpdatePageLayout({ path: { page_id: pageId }, body: { layoutData } as never, throwOnError: true });
  return unwrap<Page>(data, 'updatePageLayout');
};

export const deletePage = async (pageId: string): Promise<void> => {
  const { data } = await pagesDeletePage({ path: { page_id: pageId }, throwOnError: true });
  unwrap(data, 'deletePage');
};

export const restorePage = async (pageId: string): Promise<Page> => {
  const { data } = await pagesRestorePage({ path: { page_id: pageId }, throwOnError: true });
  return unwrap<Page>(data, 'restorePage');
};

export const permanentDeletePage = async (pageId: string): Promise<void> => {
  const { data } = await pagesPermanentDeletePage({ path: { page_id: pageId }, throwOnError: true });
  unwrap(data, 'permanentDeletePage');
};

// Version History

export interface PageVersion {
  id: string;
  pageId: string;
  versionNumber: number;
  contentHash?: string;
  label?: string;
  createdAt: string;
  layoutData?: any;
}

export const getPageVersions = async (pageId: string): Promise<PageVersion[]> => {
  const { data } = await pagesListVersions({ path: { page_id: pageId }, throwOnError: true });
  return unwrap<PageVersion[]>(data, 'getPageVersions');
};

export const createPageVersion = async (pageId: string, label?: string): Promise<PageVersion> => {
  const { data } = await pagesCreateManualVersion({ path: { page_id: pageId }, body: { label } as never, throwOnError: true });
  return unwrap<PageVersion>(data, 'createPageVersion');
};

export const rollbackPageToVersion = async (pageId: string, versionId: string): Promise<any> => {
  const { data } = await pagesRollbackToVersion({ path: { page_id: pageId }, body: { version_id: versionId } as never, throwOnError: true });
  const env = data as Envelope;
  if (!env?.success) throw new Error(env?.error || 'Failed to rollback page');
  return env;
};

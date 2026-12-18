const FOLDER_NAME_PATTERN = /^[A-Za-z0-9._-]{1,48}$/;
const CLONE_HOST = String.raw`[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?`;
const CLONE_PATH = String.raw`[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*(?:\.git)?`;
const HTTPS_CLONE_PATTERN = new RegExp(`^https://${CLONE_HOST}/${CLONE_PATH}$`);
const SSH_CLONE_PATTERN = new RegExp(`^git@${CLONE_HOST}:${CLONE_PATH}$`);
const HTTPS_CREDENTIALS_PATTERN = new RegExp(`^https://([^/@\\s]+)@(${CLONE_HOST}/${CLONE_PATH})$`);

export type FolderNameValidation =
  | Readonly<{valid: true; name: string}>
  | Readonly<{valid: false; message: string; suggestion?: string}>;

export type CloneUrlValidation =
  | Readonly<{valid: true; url: string; repoName: string; isSsh: boolean}>
  | Readonly<{
      valid: false;
      reason: 'empty' | 'credentials' | 'invalid_url' | 'unsafe_name';
      message: string;
      strippedUrl?: string;
    }>;

/** Turns a messy folder input (like "my app") into a valid project name suggestion when possible. */
export function suggestSafeFolderName(raw: string): string | undefined {
  const cleaned = raw
    .trim()
    .replace(/\s+/g, '-')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/^[.-]+|[.-]+$/g, '')
    .slice(0, 48);
  if (cleaned.length === 0 || cleaned === '.' || cleaned === '..') return undefined;
  return FOLDER_NAME_PATTERN.test(cleaned) ? cleaned : undefined;
}

export function validateProjectFolderName(raw: string): FolderNameValidation {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return {valid: false, message: 'Enter a folder name to continue.'};
  }
  if (trimmed === '.' || trimmed === '..') {
    return {valid: false, message: 'Folder name cannot be "." or "..".'};
  }
  if (!FOLDER_NAME_PATTERN.test(trimmed)) {
    const hasSpaces = /\s/.test(trimmed);
    const suggestion = suggestSafeFolderName(trimmed);
    return {
      valid: false,
      message: hasSpaces
        ? 'No spaces. Use letters, numbers, dots, dashes, or underscores.'
        : 'Use a short project name: letters, numbers, dots, dashes, or underscores.',
      ...(suggestion !== undefined && suggestion !== trimmed ? {suggestion} : {}),
    };
  }
  return {valid: true, name: trimmed};
}

export function repoNameFromUrl(url: string): string | undefined {
  const trimmed = url.trim().replace(/\/$/, '');
  const lastSegment = trimmed.split(/[/:]/).pop()?.replace(/\.git$/i, '');
  return lastSegment !== undefined &&
    lastSegment !== '.' &&
    lastSegment !== '..' &&
    FOLDER_NAME_PATTERN.test(lastSegment)
    ? lastSegment
    : undefined;
}

export function validateCloneUrl(raw: string): CloneUrlValidation {
  const url = raw.trim();
  if (url.length === 0) {
    return {valid: false, reason: 'empty', message: 'Paste an HTTPS or SSH Git URL.'};
  }
  const credMatch = HTTPS_CREDENTIALS_PATTERN.exec(url);
  if (credMatch !== null) {
    return {
      valid: false,
      reason: 'credentials',
      message: 'This URL has a token in it. Git would save it in the repo’s .git/config. For a private repo, connect GitHub.',
      strippedUrl: `https://${credMatch[2]}`,
    };
  }
  const isHttps = HTTPS_CLONE_PATTERN.test(url);
  const isSsh = SSH_CLONE_PATTERN.test(url);
  if (!isHttps && !isSsh) {
    return {
      valid: false,
      reason: 'invalid_url',
      message: 'Use an HTTPS or SSH Git URL without embedded credentials.',
    };
  }
  const repoName = repoNameFromUrl(url);
  if (repoName === undefined) {
    return {
      valid: false,
      reason: 'unsafe_name',
      message: 'Could not determine a safe project folder name.',
    };
  }
  return {valid: true, url, repoName, isSsh};
}

import {
  repoNameFromUrl,
  suggestSafeFolderName,
  validateCloneUrl,
  validateProjectFolderName,
} from '../src/projects/projectValidation';

describe('projectValidation', () => {
  test('suggests safe folder names from messy input', () => {
    expect(suggestSafeFolderName('my app')).toBe('my-app');
    expect(suggestSafeFolderName('  My Cool / Project!!  ')).toBe('My-Cool-Project');
    expect(suggestSafeFolderName('...')).toBeUndefined();
    expect(suggestSafeFolderName('   ')).toBeUndefined();
  });

  test('validates project folder names and returns suggestions when invalid', () => {
    expect(validateProjectFolderName('notes')).toEqual({valid: true, name: 'notes'});
    expect(validateProjectFolderName('  horus_app.2  ')).toEqual({valid: true, name: 'horus_app.2'});
    expect(validateProjectFolderName('')).toEqual({
      valid: false,
      message: 'Enter a folder name to continue.',
    });
    expect(validateProjectFolderName('..')).toEqual({
      valid: false,
      message: 'Folder name cannot be "." or "..".',
    });
    expect(validateProjectFolderName('my app')).toEqual({
      valid: false,
      message: 'No spaces. Use letters, numbers, dots, dashes, or underscores.',
      suggestion: 'my-app',
    });
    expect(validateProjectFolderName('../escape')).toEqual({
      valid: false,
      message: 'Use a short project name: letters, numbers, dots, dashes, or underscores.',
      suggestion: 'escape',
    });
  });

  test('extracts safe repository names from HTTPS and SSH URLs', () => {
    expect(repoNameFromUrl('https://github.com/octocat/hello-world.git')).toBe('hello-world');
    expect(repoNameFromUrl('https://gitlab.com/group/sub/project/')).toBe('project');
    expect(repoNameFromUrl('git@github.com:octocat/dotfiles.git')).toBe('dotfiles');
    expect(repoNameFromUrl('https://github.com/octocat/..')).toBeUndefined();
  });

  test('validates HTTPS and SSH clone URLs and flags embedded tokens with a clean URL', () => {
    expect(validateCloneUrl('https://github.com/octocat/hello-world.git')).toEqual({
      valid: true,
      url: 'https://github.com/octocat/hello-world.git',
      repoName: 'hello-world',
      isSsh: false,
    });
    expect(validateCloneUrl('git@github.com:octocat/private-repo.git')).toEqual({
      valid: true,
      url: 'git@github.com:octocat/private-repo.git',
      repoName: 'private-repo',
      isSsh: true,
    });
    expect(validateCloneUrl('https://ghp_secret123@github.com/octocat/private.git')).toEqual({
      valid: false,
      reason: 'credentials',
      message:
        'This URL has a token in it. Git would save it in the repo’s .git/config. For a private repo, connect GitHub.',
      strippedUrl: 'https://github.com/octocat/private.git',
    });
    expect(validateCloneUrl('http://github.com/octocat/insecure.git')).toEqual({
      valid: false,
      reason: 'invalid_url',
      message: 'Use an HTTPS or SSH Git URL without embedded credentials.',
    });
    expect(validateCloneUrl('   ')).toEqual({
      valid: false,
      reason: 'empty',
      message: 'Paste an HTTPS or SSH Git URL.',
    });
  });
});

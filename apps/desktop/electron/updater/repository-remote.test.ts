import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import * as path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { originUrlFromConfig, repositoryFromRemoteUrl, resolveCheckoutRepository } from './repository-remote'

const CONFIG = [
  '[core]',
  '\trepositoryformatversion = 0',
  '[remote "upstream"]',
  '\turl = https://github.com/NousResearch/hermes-agent.git',
  '[remote "origin"]',
  '\turl = git@github.com:Abelion512/hermes-4gent.git',
  '\tfetch = +refs/heads/*:refs/remotes/origin/*',
  '[branch "main"]',
  '\tremote = origin'
].join('\n')

const roots: string[] = []

function checkout(gitDirContents: string, pointer?: string): string {
  const root = mkdtempSync(path.join(tmpdir(), 'hermes-repo-'))

  roots.push(root)
  mkdirSync(path.join(root, 'real-git'), { recursive: true })

  if (pointer) {
    writeFileSync(path.join(root, '.git'), pointer.replace('$DIR', path.join(root, 'real-git')))
    writeFileSync(path.join(root, 'real-git', 'config'), gitDirContents)
  } else {
    mkdirSync(path.join(root, '.git'), { recursive: true })
    writeFileSync(path.join(root, '.git', 'config'), gitDirContents)
  }

  return root
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('update repository from the checkout remote', () => {
  it('reads owner/repo from every GitHub remote form git accepts', () => {
    for (const url of [
      'https://github.com/Abelion512/hermes-4gent.git',
      'https://github.com/Abelion512/hermes-4gent',
      'https://github.com/Abelion512/hermes-4gent/',
      'git@github.com:Abelion512/hermes-4gent.git',
      'ssh://git@github.com/Abelion512/hermes-4gent.git',
      'git://github.com/Abelion512/hermes-4gent',
      '  https://www.github.com/Abelion512/hermes-4gent.git  '
    ]) {
      expect(repositoryFromRemoteUrl(url)).toBe('Abelion512/hermes-4gent')
    }
  })

  it('refuses every remote that is not a GitHub repository, so the notes stay upstream', () => {
    for (const url of [
      null,
      undefined,
      '',
      '   ',
      'https://gitlab.com/Abelion512/hermes-4gent.git',
      'git@gitlab.com:Abelion512/hermes-4gent.git',
      'https://github.com/Abelion512',
      'https://github.com/Abelion512/hermes-4gent/tree/main',
      'https://github.com/Abelion512/hermes-4gent.git/extra',
      'not a url',
      '/media/abelion/Isaf/ican/project/hermes-4gent'
    ]) {
      expect(repositoryFromRemoteUrl(url)).toBeNull()
    }
  })

  it('takes the origin remote and not another remote or a branch setting', () => {
    expect(originUrlFromConfig(CONFIG)).toBe('git@github.com:Abelion512/hermes-4gent.git')
    expect(originUrlFromConfig('[remote "upstream"]\n\turl = https://github.com/x/y.git')).toBeNull()
    expect(originUrlFromConfig('[branch "main"]\n\tremote = origin')).toBeNull()
    expect(originUrlFromConfig('')).toBeNull()
  })

  it('resolves the repository of the running checkout', () => {
    expect(resolveCheckoutRepository(checkout(CONFIG))).toBe('Abelion512/hermes-4gent')
  })

  it('resolves a worktree, whose .git is a pointer to the real git directory', () => {
    expect(resolveCheckoutRepository(checkout(CONFIG, 'gitdir: $DIR\n'))).toBe('Abelion512/hermes-4gent')
  })

  it('reports nothing for a packaged install, a missing config, or a non-GitHub origin', () => {
    const packaged = mkdtempSync(path.join(tmpdir(), 'hermes-pkg-'))

    roots.push(packaged)
    expect(resolveCheckoutRepository(packaged)).toBeNull()
    expect(resolveCheckoutRepository(path.join(packaged, 'does-not-exist'))).toBeNull()
    expect(resolveCheckoutRepository(checkout('[remote "origin"]\n\turl = https://gitlab.com/a/b.git'))).toBeNull()
  })
})

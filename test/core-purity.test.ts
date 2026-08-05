import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const CORE = join(process.cwd(), 'src', 'core')

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true })
  const files = await Promise.all(
    entries.map((e) => {
      const path = join(dir, e.name)
      return e.isDirectory() ? walk(path) : Promise.resolve([path])
    }),
  )
  return files.flat()
}

/**
 * T-1 완료 기준 — 코어가 인프라에 의존하지 않음이 검사로 걸린다.
 *
 * afo의 "결정론적 도메인 코어 우선, 코어는 무엇에도 의존하지 않음"을 따른다.
 * 코어가 DB나 환경을 알게 되면 I-3(재현성)의 근거가 흔들린다 — 같은 입력에
 * 같은 결과가 나오는지가 프로세스 밖 상태에 좌우된다.
 */
describe('코어 순수성', () => {
  it('코어는 인프라·서버를 import하지 않는다', async () => {
    const files = (await walk(CORE)).filter((f) => f.endsWith('.ts'))
    expect(files.length).toBeGreaterThan(0)

    const offenders: string[] = []
    for (const file of files) {
      const src = await readFile(file, 'utf8')
      for (const m of src.matchAll(/from\s+'([^']+)'/g)) {
        const spec = m[1]!
        const forbidden =
          spec === 'pg' ||
          spec.startsWith('pg/') ||
          spec.includes('/infra/') ||
          spec.includes('/server/')
        if (forbidden) offenders.push(`${file}: ${spec}`)
      }
    }
    expect(offenders).toEqual([])
  })

  it('코어는 환경 변수를 읽지 않는다', async () => {
    const files = (await walk(CORE)).filter((f) => f.endsWith('.ts'))
    const offenders: string[] = []
    for (const file of files) {
      const src = await readFile(file, 'utf8')
      if (src.includes('process.env')) offenders.push(file)
    }
    expect(offenders).toEqual([])
  })
})

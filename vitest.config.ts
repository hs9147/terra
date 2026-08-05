import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    // DB를 쓰는 테스트 파일이 둘 이상이다. 한 파일이 스키마를 다시 만드는 동안
    // 다른 파일이 같은 DB를 쓰면 서로를 지운다.
    fileParallelism: false,
  },
})

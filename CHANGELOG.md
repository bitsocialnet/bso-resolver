# Changelog

## [0.3.6](https://github.com/bitsocialnet/bso-resolver/compare/v0.3.5...v0.3.6) (2026-12-28)

### Features

* **resolve:** verify current .bso records with optional Helios ([#25](https://github.com/bitsocialnet/bso-resolver/issues/25)) ([da533dc](https://github.com/bitsocialnet/bso-resolver/commit/da533dc2ea7789ce397365beb835fa3e1d0adf41)), closes [#1](https://github.com/bitsocialnet/bso-resolver/issues/1)

## [0.3.5](https://github.com/bitsocialnet/bso-resolver/compare/v0.3.4...v0.3.5) (2026-12-28)

## [0.3.4](https://github.com/bitsocialnet/bso-resolver/compare/v0.3.3...v0.3.4) (2026-12-28)

### Features

* **resolve:** allow direct reads and recover dropped transports safely ([#12](https://github.com/bitsocialnet/bso-resolver/issues/12)) ([2f89fc4](https://github.com/bitsocialnet/bso-resolver/commit/2f89fc484fd76f5fc15176039d825986d4b46825)), closes [#7](https://github.com/bitsocialnet/bso-resolver/issues/7) [#8](https://github.com/bitsocialnet/bso-resolver/issues/8) [#11](https://github.com/bitsocialnet/bso-resolver/issues/11) [#17](https://github.com/bitsocialnet/bso-resolver/issues/17)

## [0.3.3](https://github.com/bitsocialnet/bso-resolver/compare/v0.3.2...v0.3.3) (2026-12-19)

## [0.3.2](https://github.com/bitsocialnet/bso-resolver/compare/v0.3.1...v0.3.2) (2026-12-08)

### Bug Fixes

* **deps:** bump viem to 2.58.10, which pins a patched ws ([#21](https://github.com/bitsocialnet/bso-resolver/issues/21)) ([e2a0c8a](https://github.com/bitsocialnet/bso-resolver/commit/e2a0c8aab2fe9ed716a4701c7d0063c2ce3f1ba5))

## [0.3.1](https://github.com/bitsocialnet/bso-resolver/compare/v0.3.0...v0.3.1) (2026-12-08)

### Build System

* **deps:** require @pkcprotocol/pkc-js 0.0.175, which calls normalize() ([#20](https://github.com/bitsocialnet/bso-resolver/issues/20)) ([22ea463](https://github.com/bitsocialnet/bso-resolver/commit/22ea463c94552f0888d8a8aee753405ad9363306)), closes [pkcprotocol/pkc-js#673](https://github.com/pkcprotocol/pkc-js/issues/673)

## [0.3.0](https://github.com/bitsocialnet/bso-resolver/compare/v0.2.0...v0.3.0) (2026-12-07)

### ⚠ BREAKING CHANGES

* **resolve:** resolve() no longer resolves a name that is not already in
normalized form (for example "Example.bso"), and no longer adds ".bso" to a
name with no TLD.

* test(live): a bare name and a non-normalized spelling no longer resolve

* fix(resolve): throw for a name that is not in normalized form

Returning undefined made a wrong spelling look like an unregistered name.
Bad input now throws, as an unsupported TLD does, and the error names the
normalized spelling. Callers test a name with normalize() before resolving it.

### Bug Fixes

* **resolve:** refuse a name that is not in normalized form, add normalize() ([#19](https://github.com/bitsocialnet/bso-resolver/issues/19)) ([beea1d1](https://github.com/bitsocialnet/bso-resolver/commit/beea1d1cda75b3514eebae8196bd7f49af12995b)), closes [pkcprotocol/pkc-js#673](https://github.com/pkcprotocol/pkc-js/issues/673)

## [0.2.0](https://github.com/bitsocialnet/bso-resolver/compare/v0.1.0...v0.2.0) (2026-11-30)

### ⚠ BREAKING CHANGES

* **resolve:** only .bso names are resolved. A .eth name, or any
other TLD, makes canResolve() return false and resolve() throw. Names
are no longer looked up in ENS.

### Features

* **resolve:** resolve .bso names from the BSIP-13 registry ([#15](https://github.com/bitsocialnet/bso-resolver/issues/15)) ([4804161](https://github.com/bitsocialnet/bso-resolver/commit/4804161f77b3c3768a66c674be15ea57f75edf39))

## [0.1.0](https://github.com/bitsocialnet/bso-resolver/compare/v0.0.12...v0.1.0) (2026-11-27)

### ⚠ BREAKING CHANGES

* **logger:** resolve() and destroy() require a `log` (a pkc-logger Logger). Use @pkcprotocol/pkc-js 0.0.165 or newer; standalone callers pass Logger({ namespace }) from @pkcprotocol/pkc-logger. `error.details.provider` is now the provider's host, not its full URL.

### Features

* **logger:** log only through the log pkc-js passes ([#18](https://github.com/bitsocialnet/bso-resolver/issues/18)), closes [pkcprotocol/pkc-js#626](https://github.com/pkcprotocol/pkc-js/issues/626) [#10](https://github.com/bitsocialnet/bso-resolver/issues/10)

## [0.0.12](https://github.com/bitsocialnet/bso-resolver/compare/v0.0.11...v0.0.12) (2026-11-26)

### Bug Fixes

* **deps:** upgrade @pkcprotocol/pkc-js 0.0.22 -> 0.0.163 ([#16](https://github.com/bitsocialnet/bso-resolver/issues/16)) ([bacb3f2](https://github.com/bitsocialnet/bso-resolver/commit/bacb3f2137d30b54a30bbac7539563056fce212a))

## [0.0.11](https://github.com/bitsocialnet/bso-resolver/compare/v0.0.10...v0.0.11) (2026-10-18)

## [0.0.10](https://github.com/bitsocialnet/bso-resolver/compare/v0.0.9...v0.0.10) (2026-07-14)

### Features

* **resolve:** batch concurrent resolves into a single multicall eth_call ([cf917e8](https://github.com/bitsocialnet/bso-resolver/commit/cf917e858c8e2fb3eaea838517932e889f12761a)), closes [#5](https://github.com/bitsocialnet/bso-resolver/issues/5)

### Bug Fixes

* **ci:** clean-regenerate lock file so utf-8-validate v5 entries survive ([181e095](https://github.com/bitsocialnet/bso-resolver/commit/181e095ac6838e6c10c74a5456941c618d76b9e8))

## [0.0.9](https://github.com/bitsocialnet/bso-resolver/compare/v0.0.8...v0.0.9) (2026-07-04)

### Features

* **resolve:** support resolving at a historical block ([69e46c5](https://github.com/bitsocialnet/bso-resolver/commit/69e46c59fcfe7488b3ef90c1f7f4be0398326f2f)), closes [#3](https://github.com/bitsocialnet/bso-resolver/issues/3)

## [0.0.8](https://github.com/bitsocialnet/bso-resolver/compare/v0.0.7...v0.0.8) (2026-05-05)

### Bug Fixes

* **ci:** regenerate lock file with missing utf-8-validate v5 ([d2b120c](https://github.com/bitsocialnet/bso-resolver/commit/d2b120c3a3f7b9b33f9357d7833f0db9aa19d5a6))

## [0.0.7](https://github.com/bitsocialnet/bso-resolver/compare/v0.0.6...v0.0.7) (2026-05-02)

### Features

* implement pkc-js NameResolverInterface ([0c0db69](https://github.com/bitsocialnet/bso-resolver/commit/0c0db6973d39565cb5dc1afedb8caf8d372d5938))

### Bug Fixes

* **ci:** regenerate lock file with missing utf-8-validate v5 ([cfdffbf](https://github.com/bitsocialnet/bso-resolver/commit/cfdffbfadbc7ea051a6ddcf58cb94085b9f4124b))

## [0.0.6](https://github.com/bitsocialnet/bso-resolver/compare/v0.0.5...v0.0.6) (2026-04-19)

### Features

* record provider provenance on cached resolves ([18c7f88](https://github.com/bitsocialnet/bso-resolver/commit/18c7f88a3c22006b33e872bddc02affceaa34118))

## [0.0.5](https://github.com/bitsocialnet/bso-resolver/compare/v0.0.4...v0.0.5) (2026-04-19)

## [0.0.4](https://github.com/bitsocialnet/bso-resolver/compare/v0.0.3...v0.0.4) (2026-04-10)

### Bug Fixes

* **ci:** fix npm trusted publishing failures ([6c6d9db](https://github.com/bitsocialnet/bso-resolver/commit/6c6d9db3ad84593c2097a643e254a506129272d7))
* trigger initial trusted publishing pipeline test ([ae62998](https://github.com/bitsocialnet/bso-resolver/commit/ae629980fb7cad70c724fd1f80f39e90c5f7d9e5))

## [0.0.3](https://github.com/bitsocialnet/bso-resolver/compare/v0.0.2...v0.0.3) (2026-04-08)

## 0.0.2 (2026-04-08)

### Features

* abort/destroy cancels connections, add WebSocket transport support ([22a68e5](https://github.com/bitsocialnet/bso-resolver/commit/22a68e5f632b66aba866c7958fa8e8bcfb9359b8))
* add abortSignal support to resolveBso ([923ced7](https://github.com/bitsocialnet/bso-resolver/commit/923ced740fe3a598562d1a447e77addd19d204ab))
* add automatic versioning with release-it and CI workflows ([76dca57](https://github.com/bitsocialnet/bso-resolver/commit/76dca574fbe7b4ab11ed1daec2f8945c4542d1a7))
* add browser runtime and Vitest Playwright tests ([6098de0](https://github.com/bitsocialnet/bso-resolver/commit/6098de0d15ea973625d538b0b5daaf0ef68e9e75))
* add createBsoResolver factory with caching and singleton client ([7410b32](https://github.com/bitsocialnet/bso-resolver/commit/7410b32eda7481e3d082822a74973498086ec404))
* add input validation and error context to resolveBso ([5255ff5](https://github.com/bitsocialnet/bso-resolver/commit/5255ff5e53d72849639c5e099027e94b2c4fe7a2))
* add persistent cache with SQLite and IndexedDB backends ([7d6ba9d](https://github.com/bitsocialnet/bso-resolver/commit/7d6ba9dd4ef8c085c229c994c551aff9f1a95e3d))
* refactor to BsoResolver class with destroy() and shared resource registries ([1e56e9f](https://github.com/bitsocialnet/bso-resolver/commit/1e56e9fec3f3747af45d6f4f8be15d0acc311a9b))
* return parsed object from resolveBso ([1491791](https://github.com/bitsocialnet/bso-resolver/commit/14917911f387eb66f28c8a1f07aa413d06c898e5))
* stale-while-revalidate cache with in-flight deduplication ([8412add](https://github.com/bitsocialnet/bso-resolver/commit/8412add2dd42174f8c63cdd2268c0c3e5080017f))

### Bug Fixes

* handle unhandled errors in destroy() and IndexedDB operations ([9972b26](https://github.com/bitsocialnet/bso-resolver/commit/9972b2661bf03c3b9aafaef3cbefd873c666cf44))
* resolve IndexedDB transactions on tx.oncomplete instead of request.onsuccess ([c3130b4](https://github.com/bitsocialnet/bso-resolver/commit/c3130b4c76c0d5df3ff56ab02115db3c0283f549))

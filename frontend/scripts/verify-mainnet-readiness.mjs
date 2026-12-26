import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const ROOT = resolve(import.meta.dirname, '..')
const failures = []

function assert(cond, msg) {
  if (!cond) {
    failures.push(msg)
  } else {
    console.log(`OK   ${msg}`)
  }
}

function readJsonc(relPath) {
  const raw = readFileSync(join(ROOT, relPath), 'utf8')
  const stripped = raw
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '')
    .replace(/,\s*([}\]])/g, '$1')
  return JSON.parse(stripped)
}

function walkFiles(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) {
      walkFiles(full, out)
    } else if (/\.(ts|tsx|js|mjs)$/.test(name) && !name.includes('.test.')) {
      out.push(full)
    }
  }
  return out
}

// 1. wrangler.jsonc Mainnet isolation & canonical bindings
const wrangler = readJsonc('wrangler.jsonc')
const testnetKv = wrangler.kv_namespaces?.[0]?.id
const mainnetCfg = wrangler.env?.mainnet
const mainnetKv = mainnetCfg?.kv_namespaces?.[0]?.id
const mainnetVars = mainnetCfg?.vars ?? {}
const mainnetWalletSvc = mainnetCfg?.services?.find((s) => s.binding === 'ASTROWALLET')?.service

assert(Boolean(testnetKv) && Boolean(mainnetKv) && testnetKv !== mainnetKv, 'Dedicated Mainnet KV namespace differs from Testnet KV')
assert(mainnetWalletSvc === 'astro-wallet-server-mainnet', 'Mainnet ASTROWALLET Service Binding targets astro-wallet-server-mainnet')
assert(mainnetVars.STELLAR_NETWORK === 'mainnet', 'Mainnet vars set STELLAR_NETWORK=mainnet')
assert(mainnetVars.STELLAR_RPC_URL === 'https://mainnet.sorobanrpc.com', 'Mainnet RPC URL uses mainnet.sorobanrpc.com')
assert(mainnetVars.XLM_SAC === 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA', 'Mainnet XLM SAC matches canonical Mainnet SAC')
assert(mainnetVars.SOROSWAP_FACTORY === 'CA4HEQTL2WPEUYKYKCDOHCDNIV4QHNJ7EL4J4NQ6VADP7SYHVRYZ7AW2', 'Mainnet Soroswap Factory matches canonical Mainnet ID')
assert(mainnetVars.SOROSWAP_ROUTER === 'CAG5LRYQ5JVEUI5TEID72EYOVX44TTUJT5BQR2J6J77FH65PCCFAJDDH', 'Mainnet Soroswap Router matches canonical Mainnet ID')
assert(!mainnetVars.LAUNCHPAD_CONTRACT_ID && !mainnetVars.SOROBITS_CONTRACT_ID, 'Undeployed AstroGate contracts remain unset (fail-closed) until Gate 3 deploy')

// 2. network.ts & wallet.ts Mainnet safety
const networkSrc = readFileSync(join(ROOT, 'src/lib/network.ts'), 'utf8')
const walletSrc = readFileSync(join(ROOT, 'src/store/wallet.ts'), 'utf8')
assert(!networkSrc.includes('soroban-rpc.mainnet.stellar.org'), 'network.ts has no broken soroban-rpc.mainnet.stellar.org URL')
assert(networkSrc.includes("import.meta.env.VITE_LAUNCHPAD_CONTRACT_ID"), 'network.ts keeps Mainnet launchpadContractId env-driven')
assert(networkSrc.includes("import.meta.env.VITE_SOROBITS_CONTRACT_ID"), 'network.ts keeps Mainnet sorobitsContractId env-driven')
assert(walletSrc.includes("const isMainnet = NETWORK_NAME === 'mainnet'") && walletSrc.includes('if (isMainnet)'), 'wallet.ts disables Demo mode on Mainnet')

// 3. Zero stale handles / legacy domains / local HotWalletModal in production source
const prodFiles = [
  ...walkFiles(join(ROOT, 'src')),
  ...walkFiles(join(ROOT, 'worker')),
]
const staleHits = []
for (const file of prodFiles) {
  const txt = readFileSync(file, 'utf8')
  for (const pat of ['@AstroSoroban', 't.me/AstroSoroban', 'astro-wallet.pages.dev', 'HotWalletModal']) {
    if (txt.includes(pat)) {
      staleHits.push(`${file}: ${pat}`)
    }
  }
}
assert(staleHits.length === 0, `Zero stale handles / legacy domains / HotWalletModal in src/ & worker/${staleHits.length ? ` (${staleHits.join('; ')})` : ''}`)

// 4. CSP & HSTS headers
const headers = readFileSync(join(ROOT, 'public/_headers'), 'utf8')
assert(/content-security-policy/i.test(headers), 'public/_headers enforces Content-Security-Policy')
assert(/strict-transport-security/i.test(headers), 'public/_headers enforces Strict-Transport-Security')

if (failures.length > 0) {
  console.error(`\nFAIL (${failures.length}):`)
  for (const f of failures) console.error(`  - ${f}`)
  process.exit(1)
}
console.log('\nAstroGate Gate 3 Mainnet readiness pre-flight PASSED.')

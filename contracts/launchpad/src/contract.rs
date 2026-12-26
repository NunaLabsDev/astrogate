//! AstroGate Fair-Flywheel Launchpad Contract (v4.5).
//!
//! Guarantees fair distribution (`1,000 vXLM -> 1,000 real XLM` goal, `4.00x` curve,
//! `66%` curve / `33%` DEX / `0.30%` 15-day vesting / `0.40%` 3-checkpoint jackpots / `0.30%` ecosystem),
//! softened 3-stage curve fees (`0.30% / 0.50% / 0.25%` buys, `1.20% / 1.80% / 1.50%` sells feeding
//! LP & post-grad Soroswap Buyback-and-Burn), escrowed 3-Checkpoint Jackpot Ladder (`+5,000` Spark at `250 XLM`
//! and `+10,000` King Crown at `500 XLM` escrowed until graduation; `+25,000` Graduation Jackpot at `1,000 XLM`),
//! transfer-locked curve tokens until atomic `0.00%` cliff Soroswap graduation with 7-year contract LP lock
//! (`reclaim_expired_lp`), anti-MEV `0.25% / 0.80 XLM` buyback chunking with 2% keeper gas bounty,
//! timelocked (`>= 48h`) governance upgrades, terminal curve closure, and decaying Burn-to-Chat King Shout.

use soroban_sdk::{
    contract, contracterror, contractevent, contractimpl, contracttype, token, xdr::ToXdr, Address,
    Bytes, BytesN, ContractExecutable, Env, String, Vec,
};

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq, PartialOrd, Ord)]
#[repr(u32)]
pub enum LaunchpadError {
    /// Instance configuration missing from contract storage.
    NotInitialized = 1,
    /// Invalid supply, amount, XLM seed, burn amount, or zero-output trade.
    InvalidAmount = 2,
    /// The token/XLM pair already existed with non-zero reserves.
    PairAlreadySeeded = 3,
    /// Token metadata, shout message, or off-chain JSON metadata violates bounds.
    InvalidMetadata = 4,
    /// Trade output is below the user's minimum slippage threshold.
    SlippageExceeded = 5,
    /// Operation invalid for the token's current bonding-curve / graduation state.
    InvalidCurveState = 6,
    /// Bonding curve or creator vesting state does not exist for this token.
    CurveNotFound = 7,
    /// Nothing unlocked or milestone reserve condition not yet met.
    MilestoneNotReached = 8,
    /// New launches are temporarily paused by protocol admin.
    LaunchesPaused = 9,
    /// Unauthorized caller or missing pending admin transfer.
    Unauthorized = 10,
    /// Pending governance upgrade timelock delay has not yet elapsed.
    UpgradeNotReady = 11,
    /// No pending governance upgrade proposal is active.
    NoPendingUpgrade = 12,
    /// No escrowed checkpoint jackpot balance available to claim.
    NothingToClaim = 13,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingUpgrade {
    pub wasm_hash: BytesN<32>,
    pub execute_after: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PendingAdminTransfer {
    pub new_admin: Address,
    pub expires_at: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LaunchResult {
    pub token: Address,
    pub pair: Option<Address>,
    pub lp_minted: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LaunchParams {
    pub creator: Address,
    pub name: String,
    pub symbol: String,
    pub decimals: u32,
    pub initial_supply: i128,
    pub token_lp_amount: i128,
    pub xlm_lp_amount: i128,
    pub salt: BytesN<32>,
}

/// Fair-Flywheel v4.3 Launch parameters: fixed 10M supply (`66%` curve / `33%` DEX with
/// 7-year LP lock / `0.3%` 15-day creator vesting / `0.7%` ecosystem) with creator's
/// initial curve buy (`>= 2 XLM`) locked until graduation.
#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct FairLaunchParams {
    pub creator: Address,
    pub name: String,
    pub symbol: String,
    pub xlm_lp_amount: i128,
    pub meta: String,
    pub salt: BytesN<32>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct LaunchRecord {
    pub index: u32,
    pub creator: Address,
    pub token: Address,
    pub pair: Option<Address>,
    pub name: String,
    pub symbol: String,
    pub decimals: u32,
    pub initial_supply: i128,
    pub token_lp_amount: i128,
    pub xlm_lp_amount: i128,
    pub lp_minted: i128,
    pub meta: String,
    pub ledger: u32,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MarketCardRecord {
    pub record: LaunchRecord,
    pub curve: Vec<CurveState>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PilotRecord {
    pub launches: u32,
    pub graduations: u32,
    pub trades: u32,
    pub volume_xlm_stroops: i128,
    pub shouts: u32,
    pub king_shouts: u32,
    pub burns_triggered: u32,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CurveState {
    pub token: Address,
    pub creator: Address,
    pub graduated: bool,
    pub graduated_at: u64,
    pub pair: Option<Address>,
    pub lp_minted: i128,
    /// Net XLM tracked along the virtual curve invariant (`0..=1,000 XLM`).
    pub curve_xlm_net: i128,
    /// Total real XLM held inside the contract vault for this token (`>= curve_xlm_net`).
    pub real_xlm_vault: i128,
    /// Cumulative tokens sold on the bonding curve (`0..=6,600,000`).
    pub tokens_sold: i128,
    /// Real XLM reserved from curve fees for permissionless Soroswap buyback-and-burn.
    pub buyback_xlm_reserve: i128,
    /// Legacy Proof-of-Burn vault balance (`0` in Fair-Flywheel v4.3).
    pub burn_vault_remaining: i128,
    /// Burn stage (`0` pre-grad; `2` graduated in v4.3 with zero idle burn vault).
    pub burn_milestone_stage: u32,
    /// Total creator bonus allocation locked until post-grad 15-day vesting (`30,000` = 0.3%).
    pub creator_vesting_total: i128,
    /// Cumulative creator vesting tokens claimed so far.
    pub creator_claimed: i128,
    /// Creator's initial `launch_fair` paid seed tokens, locked until graduation.
    pub creator_seed_locked: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BuyQuote {
    pub total_xlm_charged: i128,
    pub net_xlm_to_curve: i128,
    pub treasury_fee: i128,
    pub floor_bonus: i128,
    pub tokens_out: i128,
    pub will_graduate: bool,
    pub total_fee_bps: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct SellQuote {
    pub gross_xlm_out: i128,
    pub net_xlm_out: i128,
    pub treasury_fee: i128,
    pub floor_bonus: i128,
    pub total_fee_bps: i128,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TradeResult {
    pub tokens: i128,
    pub xlm: i128,
    pub treasury_fee: i128,
    pub floor_bonus: i128,
    pub graduated: bool,
    pub pair: Option<Address>,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShoutRecord {
    pub sender: Address,
    pub amount: i128,
    pub message: String,
    pub ledger: u32,
    pub timestamp: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TokenLaunchedEvent {
    #[topic]
    pub creator: Address,
    pub token: Address,
    pub initial_supply: i128,
    pub xlm_initial: i128,
    pub is_curve: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct CurveTradeEvent {
    #[topic]
    pub token: Address,
    #[topic]
    pub trader: Address,
    pub is_buy: bool,
    pub xlm_amount: i128,
    pub token_amount: i128,
    pub treasury_fee: i128,
    pub floor_bonus: i128,
    pub curve_xlm_net: i128,
    pub tokens_sold: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TokenGraduatedEvent {
    #[topic]
    pub token: Address,
    pub pair: Address,
    pub xlm_deposited: i128,
    pub tokens_deposited: i128,
    pub lp_minted: i128,
    pub vault_burned: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct MilestoneBurnEvent {
    #[topic]
    pub token: Address,
    pub stage: u32,
    pub burned_amount: i128,
    pub total_supply_after: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct BuybackBurnEvent {
    #[topic]
    pub token: Address,
    pub xlm_spent: i128,
    pub tokens_burned: i128,
    pub total_supply_after: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ReclaimLpEvent {
    #[topic]
    pub token: Address,
    pub pair: Address,
    pub recipient: Address,
    pub lp_amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct ShoutEvent {
    #[topic]
    pub token: Address,
    pub sender: Address,
    pub amount: i128,
    pub message: String,
    pub is_king: bool,
    pub ledger: u32,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct UpgradeProposedEvent {
    pub wasm_hash: BytesN<32>,
    pub execute_after: u64,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct UpgradeExecutedEvent {
    pub wasm_hash: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct UpgradeCancelledEvent {
    pub wasm_hash: BytesN<32>,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JackpotAwardedEvent {
    #[topic]
    pub token: Address,
    #[topic]
    pub winner: Address,
    pub checkpoint_stage: u32,
    pub amount: i128,
    pub escrowed: bool,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JackpotClaimedEvent {
    #[topic]
    pub token: Address,
    #[topic]
    pub winner: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct JackpotForfeitedEvent {
    #[topic]
    pub token: Address,
    #[topic]
    pub seller: Address,
    pub amount: i128,
}

#[contractevent]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct TreasuryUpdatedEvent {
    pub new_treasury: Address,
}

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Factory,
    XlmSac,
    TokenWasmHash,
    BurnAddress,
    Treasury,
    Admin,
    PendingAdmin,
    LaunchesPaused,
    CreationFee,
    LaunchCount,
    LaunchByIndex(u32),
    TokenIndex(Address),
    Curve(Address),
    TokenShouts(Address),
    KingShout(Address),
    BuybackLastTs(Address),
    Pilot(Address),
    ReentrancyLock,
    CurveClosed(Address),
    PendingJackpot(Address, Address),
    PendingJackpotTotal(Address),
    ForfeitedJackpot(Address),
    PendingUpgrade,
    UpgradeDelay,
}

#[allow(dead_code)]
#[soroban_sdk::contractclient(name = "SoroswapFactoryClient")]
pub trait SoroswapFactoryInterface {
    fn create_pair(e: &Env, token_a: Address, token_b: Address) -> Address;
    fn get_pair(e: &Env, token_a: Address, token_b: Address) -> Address;
    fn pair_exists(e: &Env, token_a: Address, token_b: Address) -> bool;
}

#[allow(dead_code)]
#[soroban_sdk::contractclient(name = "SoroswapPairClient")]
pub trait SoroswapPairInterface {
    fn total_supply(e: &Env) -> i128;
    fn token_0(e: &Env) -> Address;
    fn token_1(e: &Env) -> Address;
    fn get_reserves(e: &Env) -> (i128, i128);
    fn deposit(e: &Env, to: Address) -> i128;
    fn swap(e: &Env, amount_0_out: i128, amount_1_out: i128, to: Address);
}

#[allow(dead_code)]
#[soroban_sdk::contractclient(name = "OwnableClient")]
pub trait OwnableInterface {
    fn renounce_ownership(e: &Env);
}

#[allow(dead_code)]
#[soroban_sdk::contractclient(name = "CurveLockTokenClient")]
pub trait CurveLockTokenInterface {
    fn lock_until_graduated(e: &Env, launchpad: Address);
    fn unlock_transfers(e: &Env);
}

#[allow(dead_code)]
#[soroban_sdk::contractclient(name = "SupplyTokenClient")]
pub trait SupplyTokenInterface {
    fn total_supply(e: &Env) -> i128;
}

#[allow(dead_code)]
#[soroban_sdk::contractclient(name = "TokenTtlClient")]
pub trait TokenTtlInterface {
    fn extend_ttl(e: &Env);
}

/// 1 day ≈ 17,280 ledgers (~5s per ledger on Stellar).
const DAY_IN_LEDGERS: u32 = 17_280;
/// Unified 90-day TTL across instance and persistent registry entries.
const TTL_BUMP_AMOUNT: u32 = 90 * DAY_IN_LEDGERS;
const TTL_THRESHOLD: u32 = TTL_BUMP_AMOUNT - (7 * DAY_IN_LEDGERS);

const BPS_DENOMINATOR: i128 = 10_000;
const STROOPS_PER_UNIT: i128 = 10_000_000;

/// Legacy direct-launch bounds (`launch_token`).
const MIN_INITIAL_SUPPLY: i128 = 1_000;
const MAX_INITIAL_SUPPLY: i128 = 10_000_000_000_000_000_000;
const MIN_LP_ALLOCATION_BPS: i128 = 9_950;
/// Minimum 2 XLM (`20_000_000` stroops) initial buy / seed.
const MIN_XLM_LP_STROOPS: i128 = 20_000_000;
/// Minimum 0.01 XLM (`100_000` stroops) bonding curve buy to prevent 1-stroop dust griefing.
const MIN_BUY_XLM_STROOPS: i128 = 100_000;
/// Minimum 10 XLM (`100_000_000` stroops) qualifying buy for checkpoint / graduation jackpots.
const MIN_JACKPOT_BUY_STROOPS: i128 = 10 * STROOPS_PER_UNIT;
/// 24-hour post-graduation lock before escrowed jackpots can be claimed.
const JACKPOT_CLAIM_LOCK_SECONDS: u64 = 86_400;
/// Explicit 7-day acceptance window for 2-step admin transfers.
const ADMIN_TRANSFER_WINDOW_SECONDS: u64 = 7 * 86_400;
/// Fixed protocol creation fee (`7 XLM`) transferred directly to treasury on `launch_fair`.
const CREATION_FEE_STROOPS: i128 = 7 * STROOPS_PER_UNIT;

/// Fair-Flywheel v4.4 constants (10M supply, 7 decimals, 66 / 33 / 0.30 / 0.40 jackpots / 0.30 dev + 7Y LP Lock).
const FAIR_DECIMALS: u32 = 7;
const FAIR_INITIAL_SUPPLY: i128 = 10_000_000 * STROOPS_PER_UNIT; // 100_000_000_000_000
const CURVE_TOKENS_ALLOC: i128 = 6_600_000 * STROOPS_PER_UNIT; // 66.00%
const DEX_TOKENS_ALLOC: i128 = 3_300_000 * STROOPS_PER_UNIT; // 33.00%
const BURN_VAULT_TOKENS_ALLOC: i128 = 0; // 0.0% (no artificial burn vault; organic Buyback & Shout burns only)
const CREATOR_VESTING_ALLOC: i128 = 30_000 * STROOPS_PER_UNIT; // 0.30% (5 x 6,000 over 15d post-grad)
const SPARK_JACKPOT_ALLOC: i128 = 5_000 * STROOPS_PER_UNIT; // 0.05% (250 XLM checkpoint bonus)
const CROWN_JACKPOT_ALLOC: i128 = 10_000 * STROOPS_PER_UNIT; // 0.10% (500 XLM King Crown checkpoint bonus)
const GRADUATION_JACKPOT_ALLOC: i128 = 25_000 * STROOPS_PER_UNIT; // 0.25% (1,000 XLM Graduation Jackpot)
const DEV_ECOSYSTEM_ALLOC: i128 = 30_000 * STROOPS_PER_UNIT; // 0.30% (transferred to treasury at graduation)

/// Virtual LP parameters (`1,000 vXLM -> 1,000 real XLM goal`, `4.00x` curve, `0.00%` graduation cliff).
const CURVE_VIRTUAL_XLM_START: i128 = 1_000 * STROOPS_PER_UNIT; // 10_000_000_000
const CURVE_REAL_XLM_GOAL: i128 = 1_000 * STROOPS_PER_UNIT; // 10_000_000_000
const CURVE_VIRTUAL_TOKEN_START: i128 = 13_200_000 * STROOPS_PER_UNIT; // 132_000_000_000_000

/// 7-Year LP Time-Lock (`220,752,000s`): Soroswap LP minted at graduation stays locked in the
/// Launchpad contract for 7 years before dormant pools can be reclaimed by protocol treasury.
const LP_LOCK_DURATION_SECONDS: u64 = 7 * 365 * 86_400;

/// 3-Stage Softened Dynamic Fees & Jackpot Checkpoints:
/// - Stage 1 (<250 XLM, 0-25%): Buy 0.30% (20+10 bps), Sell 1.20% (30+90 bps) | Goal: +5K at 250 XLM
/// - Stage 2 (250..500 XLM, 25-50%): Buy 0.50% (30+20 bps), Sell 1.80% (40+140 bps) | Goal: +10K at 500 XLM
/// - Stage 3 (500..1,000 XLM, 50-100%): Buy 0.25% (15+10 bps), Sell 1.50% (30+120 bps) | Goal: +25K at 1,000 XLM
const STAGE_1_XLM: i128 = 250 * STROOPS_PER_UNIT;
const STAGE_2_XLM: i128 = 500 * STROOPS_PER_UNIT;
const BUY_TREASURY_EARLY_BPS: i128 = 20;
const BUY_FLOOR_EARLY_BPS: i128 = 10;
const BUY_TREASURY_MID_BPS: i128 = 30;
const BUY_FLOOR_MID_BPS: i128 = 20;
const BUY_TREASURY_SPRINT_BPS: i128 = 15;
const BUY_FLOOR_SPRINT_BPS: i128 = 10;
const SELL_TREASURY_EARLY_BPS: i128 = 30;
const SELL_FLOOR_EARLY_BPS: i128 = 90;
const SELL_TREASURY_MID_BPS: i128 = 40;
const SELL_FLOOR_MID_BPS: i128 = 140;
const SELL_TREASURY_SPRINT_BPS: i128 = 30;
const SELL_FLOOR_SPRINT_BPS: i128 = 120;
/// 60% of surplus `floor_bonus` at graduation funds post-grad Soroswap Buyback & Burn; 40% deepens DEX LP.
const BUYBACK_RESERVE_SHARE_BPS: i128 = 6_000;
/// Cap each permissionless buyback chunk to `min(0.25% of pool XLM reserve, 0.80 XLM)`
/// per cooldown window (with zero <1 XLM bypass) so Soroswap's 0.60% round-trip fee
/// guarantees sandwich MEV is strictly net-negative for every reserve level >= 330 XLM.
const BUYBACK_MAX_CHUNK_BPS: i128 = 25;
const BUYBACK_MAX_CHUNK_ABSOLUTE: i128 = 8_000_000; // 0.80 XLM
const BUYBACK_MIN_DUST_STROOPS: i128 = 10_000; // 0.001 XLM swept to treasury
const BUYBACK_KEEPER_BOUNTY_BPS: i128 = 200; // 2% caller gas rebate
const BUYBACK_MAX_BOUNTY_STROOPS: i128 = 500_000; // 0.05 XLM max rebate
const BUYBACK_COOLDOWN_SECONDS: u64 = 300;

/// Governance upgrade timelock bounds (minimum 48h mandatory exit window).
const MIN_UPGRADE_TIMELOCK_SECONDS: u64 = 48 * 3_600;
const MAX_UPGRADE_TIMELOCK_SECONDS: u64 = 30 * 86_400;

/// Milestone 2 burn trigger: Soroswap pair real XLM reserve >= 1,800 XLM.
const MILESTONE_2_PAIR_XLM: i128 = 1_800 * STROOPS_PER_UNIT;

/// Post-graduation creator vesting: 5 tranches of 20% (10,000 tokens) every 3 days (15 days total).
const VESTING_INTERVAL_SECONDS: u64 = 3 * 86_400;
const VESTING_PHASES: u64 = 5;

/// 3-tier Burn-to-Chat: minimum 50 tokens, King Shout >= 5,000 tokens with 24h half-life decay.
const MIN_SHOUT_BURN: i128 = 50 * STROOPS_PER_UNIT;
const KING_SHOUT_MIN_BURN: i128 = 5_000 * STROOPS_PER_UNIT;
const KING_SHOUT_DECAY_SECONDS: u64 = 86_400;

const MAX_OFFCHAIN_META_BYTES: u32 = 512;
const MAX_SHOUT_BYTES: u32 = 160;
const MAX_SHOUTS_PER_TOKEN: u32 = 15;
const MAX_LAUNCH_PAGE_SIZE: u32 = 20;

#[contract]
pub struct Launchpad;

#[contractimpl]
impl Launchpad {
    /// Initializes the launchpad with network addresses, token WASM hash, burn address, and developer treasury.
    pub fn __constructor(
        e: &Env,
        factory: Address,
        xlm_sac: Address,
        token_wasm_hash: BytesN<32>,
        burn_address: Address,
        treasury: Address,
    ) {
        e.storage().instance().set(&DataKey::Factory, &factory);
        e.storage().instance().set(&DataKey::XlmSac, &xlm_sac);
        e.storage()
            .instance()
            .set(&DataKey::TokenWasmHash, &token_wasm_hash);
        e.storage()
            .instance()
            .set(&DataKey::BurnAddress, &burn_address);
        e.storage().instance().set(&DataKey::Treasury, &treasury);
        e.storage().instance().set(&DataKey::Admin, &treasury);
        e.storage().instance().set(&DataKey::LaunchesPaused, &false);
        e.storage().instance().set(&DataKey::LaunchCount, &0u32);
        Self::extend_ttl(e);
    }

    /// Pauses or unpauses new token launches (`launch_fair` / `launch_token`); never blocks sells or claims.
    pub fn set_paused(e: &Env, paused: bool) -> Result<(), LaunchpadError> {
        Self::require_admin_auth(e)?;
        e.storage()
            .instance()
            .set(&DataKey::LaunchesPaused, &paused);
        Self::extend_ttl(e);
        Ok(())
    }

    /// Rotates the developer treasury address (admin only).
    pub fn set_treasury(e: &Env, new_treasury: Address) -> Result<(), LaunchpadError> {
        Self::require_admin_auth(e)?;
        e.storage()
            .instance()
            .set(&DataKey::Treasury, &new_treasury);
        TreasuryUpdatedEvent { new_treasury }.publish(e);
        Self::extend_ttl(e);
        Ok(())
    }

    /// Updates the token WASM hash used for future token deployments (admin only).
    pub fn set_token_wasm_hash(e: &Env, new_wasm_hash: BytesN<32>) -> Result<(), LaunchpadError> {
        Self::require_admin_auth(e)?;
        e.storage()
            .instance()
            .set(&DataKey::TokenWasmHash, &new_wasm_hash);
        Self::extend_ttl(e);
        Ok(())
    }

    /// Updates the flat token creation fee in stroops (0..=1,000 XLM, admin only)
    /// so protocol pricing can track XLM/USDC without redeploying the contract.
    pub fn set_creation_fee(e: &Env, new_fee_stroops: i128) -> Result<(), LaunchpadError> {
        Self::require_admin_auth(e)?;
        if !(0..=1_000 * STROOPS_PER_UNIT).contains(&new_fee_stroops) {
            return Err(LaunchpadError::InvalidAmount);
        }
        e.storage()
            .instance()
            .set(&DataKey::CreationFee, &new_fee_stroops);
        Self::extend_ttl(e);
        Ok(())
    }

    /// Starts a 2-step admin transfer to `new_admin` with an explicit 7-day timestamp expiry.
    pub fn transfer_admin(e: &Env, new_admin: Address) -> Result<(), LaunchpadError> {
        Self::require_admin_auth(e)?;
        let pending = PendingAdminTransfer {
            new_admin,
            expires_at: e
                .ledger()
                .timestamp()
                .saturating_add(ADMIN_TRANSFER_WINDOW_SECONDS),
        };
        e.storage().instance().set(&DataKey::PendingAdmin, &pending);
        Self::extend_ttl(e);
        Ok(())
    }

    /// Cancels an active pending 2-step admin transfer (admin only).
    pub fn cancel_admin_transfer(e: &Env) -> Result<(), LaunchpadError> {
        Self::require_admin_auth(e)?;
        if !e.storage().instance().has(&DataKey::PendingAdmin) {
            return Err(LaunchpadError::Unauthorized);
        }
        e.storage().instance().remove(&DataKey::PendingAdmin);
        Self::extend_ttl(e);
        Ok(())
    }

    /// Completes a pending 2-step admin transfer before its explicit timestamp expiry.
    pub fn accept_admin(e: &Env) -> Result<(), LaunchpadError> {
        let pending: PendingAdminTransfer = e
            .storage()
            .instance()
            .get(&DataKey::PendingAdmin)
            .ok_or(LaunchpadError::Unauthorized)?;
        if e.ledger().timestamp() > pending.expires_at {
            e.storage().instance().remove(&DataKey::PendingAdmin);
            Self::extend_ttl(e);
            return Err(LaunchpadError::Unauthorized);
        }
        pending.new_admin.require_auth();
        e.storage()
            .instance()
            .set(&DataKey::Admin, &pending.new_admin);
        e.storage().instance().remove(&DataKey::PendingAdmin);
        e.storage().instance().remove(&DataKey::PendingUpgrade);
        Self::extend_ttl(e);
        Ok(())
    }

    /// Configures the governance upgrade timelock delay (`48h..=30d`, admin only);
    /// blocked while a pending upgrade is active.
    pub fn set_upgrade_delay(e: &Env, delay_seconds: u64) -> Result<(), LaunchpadError> {
        Self::require_admin_auth(e)?;
        if e.storage().instance().has(&DataKey::PendingUpgrade) {
            return Err(LaunchpadError::InvalidCurveState);
        }
        if !(MIN_UPGRADE_TIMELOCK_SECONDS..=MAX_UPGRADE_TIMELOCK_SECONDS).contains(&delay_seconds) {
            return Err(LaunchpadError::InvalidAmount);
        }
        e.storage()
            .instance()
            .set(&DataKey::UpgradeDelay, &delay_seconds);
        Self::extend_ttl(e);
        Ok(())
    }

    /// Queues a Launchpad WASM upgrade with a mandatory >= 48h timelock so users can exit curves first.
    pub fn propose_upgrade(
        e: &Env,
        new_wasm_hash: BytesN<32>,
    ) -> Result<PendingUpgrade, LaunchpadError> {
        Self::require_admin_auth(e)?;
        let delay: u64 = e
            .storage()
            .instance()
            .get(&DataKey::UpgradeDelay)
            .unwrap_or(MIN_UPGRADE_TIMELOCK_SECONDS)
            .max(MIN_UPGRADE_TIMELOCK_SECONDS);
        let execute_after = e.ledger().timestamp().saturating_add(delay);
        let pending = PendingUpgrade {
            wasm_hash: new_wasm_hash.clone(),
            execute_after,
        };
        e.storage()
            .instance()
            .set(&DataKey::PendingUpgrade, &pending);
        UpgradeProposedEvent {
            wasm_hash: new_wasm_hash,
            execute_after,
        }
        .publish(e);
        Self::extend_ttl(e);
        Ok(pending)
    }

    /// Executes a queued Launchpad WASM upgrade once its mandatory timelock delay has elapsed.
    pub fn execute_upgrade(e: &Env) -> Result<(), LaunchpadError> {
        Self::require_admin_auth(e)?;
        let pending: PendingUpgrade = e
            .storage()
            .instance()
            .get(&DataKey::PendingUpgrade)
            .ok_or(LaunchpadError::NoPendingUpgrade)?;
        if e.ledger().timestamp() < pending.execute_after {
            return Err(LaunchpadError::UpgradeNotReady);
        }
        e.storage().instance().remove(&DataKey::PendingUpgrade);
        UpgradeExecutedEvent {
            wasm_hash: pending.wasm_hash.clone(),
        }
        .publish(e);
        e.deployer()
            .update_current_contract(ContractExecutable::Wasm(pending.wasm_hash));
        Ok(())
    }

    /// Cancels a pending Launchpad WASM upgrade proposal (admin only).
    pub fn cancel_upgrade(e: &Env) -> Result<(), LaunchpadError> {
        Self::require_admin_auth(e)?;
        let pending: PendingUpgrade = e
            .storage()
            .instance()
            .get(&DataKey::PendingUpgrade)
            .ok_or(LaunchpadError::NoPendingUpgrade)?;
        e.storage().instance().remove(&DataKey::PendingUpgrade);
        UpgradeCancelledEvent {
            wasm_hash: pending.wasm_hash,
        }
        .publish(e);
        Self::extend_ttl(e);
        Ok(())
    }

    /// Returns the currently queued WASM upgrade proposal, if any.
    pub fn get_pending_upgrade(e: &Env) -> Option<PendingUpgrade> {
        e.storage().instance().get(&DataKey::PendingUpgrade)
    }

    /// Fair-Flywheel v4.3 launch: deploys fixed 10M token with P2P transfers locked until
    /// graduation, renounces mint authority, initializes the `1,000 vXLM -> 1,000 XLM` curve
    /// (`66/33/0.3/0.7`), and executes the creator's initial atomic buy (`>= 2 XLM`, locked
    /// inside contract until graduation).
    pub fn launch_fair(e: &Env, params: FairLaunchParams) -> Result<LaunchResult, LaunchpadError> {
        params.creator.require_auth();
        Self::require_not_paused(e)?;

        if params.name.is_empty()
            || params.name.len() > 32
            || params.symbol.is_empty()
            || params.symbol.len() > 32
            || params.meta.len() > MAX_OFFCHAIN_META_BYTES
        {
            return Err(LaunchpadError::InvalidMetadata);
        }

        if params.xlm_lp_amount < MIN_XLM_LP_STROOPS {
            return Err(LaunchpadError::InvalidAmount);
        }

        Self::extend_ttl(e);
        let this = e.current_contract_address();
        let xlm_sac = Self::require_xlm_sac(e)?;
        let treasury = Self::require_treasury(e)?;
        // Charge configurable creation fee atomically straight to treasury.
        let creation_fee = Self::get_creation_fee(e);
        if creation_fee > 0 {
            token::Client::new(e, &xlm_sac).transfer(&params.creator, &treasury, &creation_fee);
        }

        let wasm_hash = Self::require_token_wasm_hash(e)?;
        let token_addr = Self::deploy_capped_token(
            e,
            &params.creator,
            &this,
            wasm_hash,
            params.name.clone(),
            params.symbol.clone(),
            FAIR_DECIMALS,
            FAIR_INITIAL_SUPPLY,
            params.salt,
            true,
        );

        let curve = CurveState {
            token: token_addr.clone(),
            creator: params.creator.clone(),
            graduated: false,
            graduated_at: 0,
            pair: None,
            lp_minted: 0,
            curve_xlm_net: 0,
            real_xlm_vault: 0,
            tokens_sold: 0,
            buyback_xlm_reserve: 0,
            burn_vault_remaining: BURN_VAULT_TOKENS_ALLOC,
            burn_milestone_stage: 0,
            creator_vesting_total: CREATOR_VESTING_ALLOC,
            creator_claimed: 0,
            creator_seed_locked: 0,
        };
        let curve_key = DataKey::Curve(token_addr.clone());
        e.storage().persistent().set(&curve_key, &curve);
        Self::bump_persistent(e, &curve_key);

        let index = Self::get_launch_count(e);
        let record = LaunchRecord {
            index,
            creator: params.creator.clone(),
            token: token_addr.clone(),
            pair: None,
            name: params.name,
            symbol: params.symbol,
            decimals: FAIR_DECIMALS,
            initial_supply: FAIR_INITIAL_SUPPLY,
            token_lp_amount: DEX_TOKENS_ALLOC,
            xlm_lp_amount: params.xlm_lp_amount,
            lp_minted: 0,
            meta: params.meta,
            ledger: e.ledger().sequence(),
            timestamp: e.ledger().timestamp(),
        };
        Self::save_launch_record(e, index, &token_addr, &record);
        Self::update_pilot(e, &params.creator, |p| {
            p.launches = p.launches.saturating_add(1);
        });

        TokenLaunchedEvent {
            creator: params.creator.clone(),
            token: token_addr.clone(),
            initial_supply: FAIR_INITIAL_SUPPLY,
            xlm_initial: params.xlm_lp_amount,
            is_curve: true,
        }
        .publish(e);

        // Execute creator's initial fair buy on the virtual curve atomically (tokens held until grad)
        let trade = Self::execute_curve_buy(
            e,
            &params.creator,
            &token_addr,
            params.xlm_lp_amount,
            1,
            true,
        )?;

        Ok(LaunchResult {
            token: token_addr,
            pair: trade.pair,
            lp_minted: if trade.graduated {
                Self::get_curve(e, record.token)
                    .map(|c| c.lp_minted)
                    .unwrap_or(0)
            } else {
                0
            },
        })
    }

    /// Quotes buying tokens on an active bonding curve before graduation.
    pub fn quote_buy(
        e: &Env,
        token: Address,
        xlm_amount: i128,
    ) -> Result<BuyQuote, LaunchpadError> {
        if xlm_amount <= 0 {
            return Err(LaunchpadError::InvalidAmount);
        }
        if Self::is_closed_internal(e, &token) {
            return Err(LaunchpadError::InvalidCurveState);
        }
        let curve = Self::get_curve(e, token).ok_or(LaunchpadError::CurveNotFound)?;
        if curve.graduated {
            return Err(LaunchpadError::InvalidCurveState);
        }
        Self::compute_buy_quote(&curve, xlm_amount)
    }

    /// Quotes selling tokens back into an active bonding curve before graduation.
    pub fn quote_sell(
        e: &Env,
        token: Address,
        token_amount: i128,
    ) -> Result<SellQuote, LaunchpadError> {
        if token_amount <= 0 {
            return Err(LaunchpadError::InvalidAmount);
        }
        if Self::is_closed_internal(e, &token) {
            return Err(LaunchpadError::InvalidCurveState);
        }
        let curve = Self::get_curve(e, token).ok_or(LaunchpadError::CurveNotFound)?;
        if curve.graduated {
            return Err(LaunchpadError::InvalidCurveState);
        }
        if token_amount > curve.tokens_sold {
            return Err(LaunchpadError::InvalidAmount);
        }
        Self::compute_sell_quote(&curve, token_amount)
    }

    /// Buys tokens from the bonding curve up to `max_xlm_in`.
    /// Automatically escrows Spark/Crown checkpoint jackpots until graduation,
    /// unlocks transfers, and seeds Soroswap LP at 1,000 net XLM.
    pub fn buy_curve(
        e: &Env,
        buyer: Address,
        token: Address,
        max_xlm_in: i128,
        min_tokens_out: i128,
    ) -> Result<TradeResult, LaunchpadError> {
        buyer.require_auth();
        if max_xlm_in < MIN_BUY_XLM_STROOPS || min_tokens_out < 0 {
            return Err(LaunchpadError::InvalidAmount);
        }
        Self::extend_ttl(e);
        Self::execute_curve_buy(e, &buyer, &token, max_xlm_in, min_tokens_out, false)
    }

    /// Sells tokens back to the bonding curve before graduation with slippage protection.
    pub fn sell_curve(
        e: &Env,
        seller: Address,
        token: Address,
        token_amount: i128,
        min_xlm_out: i128,
    ) -> Result<TradeResult, LaunchpadError> {
        seller.require_auth();
        if token_amount <= 0 || min_xlm_out < 0 {
            return Err(LaunchpadError::InvalidAmount);
        }
        Self::extend_ttl(e);
        if Self::is_closed_internal(e, &token) {
            return Err(LaunchpadError::InvalidCurveState);
        }

        let curve_key = DataKey::Curve(token.clone());
        let mut curve: CurveState = e
            .storage()
            .persistent()
            .get(&curve_key)
            .ok_or(LaunchpadError::CurveNotFound)?;
        if curve.graduated {
            return Err(LaunchpadError::InvalidCurveState);
        }
        if token_amount > curve.tokens_sold {
            return Err(LaunchpadError::InvalidAmount);
        }

        let quote = Self::compute_sell_quote(&curve, token_amount)?;
        if quote.net_xlm_out <= 0 || quote.gross_xlm_out > curve.curve_xlm_net {
            return Err(LaunchpadError::InvalidAmount);
        }
        if quote.net_xlm_out < min_xlm_out {
            return Err(LaunchpadError::SlippageExceeded);
        }

        // Effects: update state before external token transfers
        curve.curve_xlm_net -= quote.gross_xlm_out;
        curve.tokens_sold -= token_amount;
        if curve.tokens_sold == 0 {
            // Retain any sub-unit rounding dust inside real_xlm_vault as pool floor backing
            curve.curve_xlm_net = 0;
        }
        let vault_outflow = quote.net_xlm_out + quote.treasury_fee;
        if vault_outflow > curve.real_xlm_vault {
            return Err(LaunchpadError::InvalidAmount);
        }
        curve.real_xlm_vault -= vault_outflow;
        e.storage().persistent().set(&curve_key, &curve);
        Self::bump_persistent(e, &curve_key);

        // Selling pre-graduation forfeits any pending checkpoint jackpot held by `seller`.
        let jp_key = DataKey::PendingJackpot(token.clone(), seller.clone());
        let forfeited: i128 = e.storage().persistent().get(&jp_key).unwrap_or(0);
        if forfeited > 0 {
            e.storage().persistent().remove(&jp_key);
            let total_key = DataKey::PendingJackpotTotal(token.clone());
            let total_escrowed: i128 = e
                .storage()
                .persistent()
                .get(&total_key)
                .unwrap_or(forfeited);
            let rem = total_escrowed.saturating_sub(forfeited);
            if rem > 0 {
                e.storage().persistent().set(&total_key, &rem);
                Self::bump_persistent(e, &total_key);
            } else {
                e.storage().persistent().remove(&total_key);
            }
            let forfeited_key = DataKey::ForfeitedJackpot(token.clone());
            let prev_forfeited: i128 = e.storage().persistent().get(&forfeited_key).unwrap_or(0);
            e.storage()
                .persistent()
                .set(&forfeited_key, &(prev_forfeited + forfeited));
            Self::bump_persistent(e, &forfeited_key);

            JackpotForfeitedEvent {
                token: token.clone(),
                seller: seller.clone(),
                amount: forfeited,
            }
            .publish(e);
        }

        // Interactions
        let this = e.current_contract_address();
        let xlm_sac = Self::require_xlm_sac(e)?;
        let treasury = Self::require_treasury(e)?;
        let xlm_client = token::Client::new(e, &xlm_sac);

        token::Client::new(e, &token).transfer(&seller, &this, &token_amount);
        if quote.treasury_fee > 0 {
            xlm_client.transfer(&this, &treasury, &quote.treasury_fee);
        }
        xlm_client.transfer(&this, &seller, &quote.net_xlm_out);

        Self::bump_launch_record_ttl(e, &token);
        Self::update_pilot(e, &seller, |p| {
            p.trades = p.trades.saturating_add(1);
            p.volume_xlm_stroops = p.volume_xlm_stroops.saturating_add(quote.net_xlm_out);
        });

        CurveTradeEvent {
            token,
            trader: seller,
            is_buy: false,
            xlm_amount: quote.net_xlm_out,
            token_amount,
            treasury_fee: quote.treasury_fee,
            floor_bonus: quote.floor_bonus,
            curve_xlm_net: curve.curve_xlm_net,
            tokens_sold: curve.tokens_sold,
        }
        .publish(e);

        Ok(TradeResult {
            tokens: token_amount,
            xlm: quote.net_xlm_out,
            treasury_fee: quote.treasury_fee,
            floor_bonus: quote.floor_bonus,
            graduated: false,
            pair: None,
        })
    }

    /// Legacy milestone burn entrypoint (active only on v4.2 tokens with `burn_vault_remaining > 0`).
    pub fn trigger_milestone_burn(e: &Env, token: Address) -> Result<i128, LaunchpadError> {
        Self::extend_ttl(e);
        let curve_key = DataKey::Curve(token.clone());
        let mut curve: CurveState = e
            .storage()
            .persistent()
            .get(&curve_key)
            .ok_or(LaunchpadError::CurveNotFound)?;

        if !curve.graduated || curve.burn_milestone_stage != 1 || curve.burn_vault_remaining <= 0 {
            return Err(LaunchpadError::InvalidCurveState);
        }
        let pair_addr = curve
            .pair
            .clone()
            .ok_or(LaunchpadError::InvalidCurveState)?;
        let xlm_sac = Self::require_xlm_sac(e)?;

        let pair_client = SoroswapPairClient::new(e, &pair_addr);
        let token0 = pair_client.token_0();
        let (r0, r1) = pair_client.get_reserves();
        let reserve_xlm = if token0 == xlm_sac { r0 } else { r1 };
        if reserve_xlm < MILESTONE_2_PAIR_XLM {
            return Err(LaunchpadError::MilestoneNotReached);
        }

        let burned_amount = curve.burn_vault_remaining;
        curve.burn_vault_remaining = 0;
        curve.burn_milestone_stage = 2;
        e.storage().persistent().set(&curve_key, &curve);
        Self::bump_persistent(e, &curve_key);

        let this = e.current_contract_address();
        token::Client::new(e, &token).burn(&this, &burned_amount);
        let total_supply_after = SupplyTokenClient::new(e, &token).total_supply();
        Self::bump_launch_record_ttl(e, &token);

        MilestoneBurnEvent {
            token: token.clone(),
            stage: 2,
            burned_amount,
            total_supply_after,
        }
        .publish(e);

        if curve.buyback_xlm_reserve > 0 {
            let _ = Self::execute_buyback_burn_internal(e, &curve_key, &mut curve, &token, None);
        }

        Ok(burned_amount)
    }

    /// Permissionlessly swaps one anti-MEV chunk (`min(0.25% pool XLM, 0.80 XLM)`) from the
    /// graduated `buyback_xlm_reserve` on Soroswap DEX and burns the received tokens via `token.burn()`.
    pub fn trigger_buyback_burn(e: &Env, token: Address) -> Result<i128, LaunchpadError> {
        Self::extend_ttl(e);
        let curve_key = DataKey::Curve(token.clone());
        let mut curve: CurveState = e
            .storage()
            .persistent()
            .get(&curve_key)
            .ok_or(LaunchpadError::CurveNotFound)?;
        if !curve.graduated {
            return Err(LaunchpadError::InvalidCurveState);
        }
        if curve.buyback_xlm_reserve <= 0 {
            return Err(LaunchpadError::MilestoneNotReached);
        }
        Self::execute_buyback_burn_internal(e, &curve_key, &mut curve, &token, None)
    }

    /// Permissionless keeper buyback-and-burn that awards a 2% (<= 0.05 XLM) gas rebate
    /// and credits `PilotRecord.burns_triggered` to `caller`.
    pub fn trigger_buyback_burn_with_bounty(
        e: &Env,
        caller: Address,
        token: Address,
    ) -> Result<i128, LaunchpadError> {
        caller.require_auth();
        Self::extend_ttl(e);
        let curve_key = DataKey::Curve(token.clone());
        let mut curve: CurveState = e
            .storage()
            .persistent()
            .get(&curve_key)
            .ok_or(LaunchpadError::CurveNotFound)?;
        if !curve.graduated {
            return Err(LaunchpadError::InvalidCurveState);
        }
        if curve.buyback_xlm_reserve <= 0 {
            return Err(LaunchpadError::MilestoneNotReached);
        }
        Self::execute_buyback_burn_internal(e, &curve_key, &mut curve, &token, Some(&caller))
    }

    /// Sweeps stranded floor fee dust to treasury when an ungraduated curve
    /// has zero active circulating curve liability (`tokens_sold == 0`, all
    /// circulating curve tokens were burned, or an abandoned curve `>= 30 days` old
    /// where all external traders exited so `tokens_sold == creator_seed_locked`).
    /// For 30-day abandoned curves, returns creator's net curve XLM principal to `creator`
    /// (never confiscating it to treasury), sweeps only fee dust to treasury, and permanently
    /// closes the curve so it can never reopen in an inconsistent state.
    pub fn sweep_empty_curve_fees(e: &Env, token: Address) -> Result<i128, LaunchpadError> {
        Self::extend_ttl(e);
        if Self::is_closed_internal(e, &token) {
            return Err(LaunchpadError::InvalidCurveState);
        }
        let curve_key = DataKey::Curve(token.clone());
        let mut curve: CurveState = e
            .storage()
            .persistent()
            .get(&curve_key)
            .ok_or(LaunchpadError::CurveNotFound)?;
        if curve.graduated {
            return Err(LaunchpadError::InvalidCurveState);
        }
        let this = e.current_contract_address();
        let xlm_sac = Self::require_xlm_sac(e)?;
        let treasury = Self::require_treasury(e)?;
        let xlm_client = token::Client::new(e, &xlm_sac);

        if curve.creator_seed_locked > 0 && Self::external_tokens_unsellable(&curve) {
            let launched_at = Self::get_launch(e, token.clone())
                .map(|r| r.timestamp)
                .unwrap_or(u64::MAX);
            if e.ledger().timestamp() < launched_at.saturating_add(30 * 86_400) {
                return Err(LaunchpadError::InvalidCurveState);
            }
            let creator = curve.creator.clone();
            let creator_principal = curve.curve_xlm_net.min(curve.real_xlm_vault).max(0);
            let fee_dust = curve.real_xlm_vault.saturating_sub(creator_principal);

            curve.creator_seed_locked = 0;
            curve.tokens_sold = 0;
            curve.curve_xlm_net = 0;
            curve.real_xlm_vault = 0;
            e.storage().persistent().set(&curve_key, &curve);
            Self::bump_persistent(e, &curve_key);

            let closed_key = DataKey::CurveClosed(token.clone());
            e.storage().persistent().set(&closed_key, &true);
            Self::bump_persistent(e, &closed_key);
            e.storage()
                .persistent()
                .remove(&DataKey::PendingJackpotTotal(token.clone()));
            e.storage()
                .persistent()
                .remove(&DataKey::ForfeitedJackpot(token.clone()));

            if creator_principal > 0 {
                xlm_client.transfer(&this, &creator, &creator_principal);
            }
            if fee_dust > 0 {
                xlm_client.transfer(&this, &treasury, &fee_dust);
            }
            Self::bump_launch_record_ttl(e, &token);
            return Ok(fee_dust);
        }

        let contract_tok_bal = token::Client::new(e, &token).balance(&this);
        let all_circulating_burned = curve.creator_seed_locked == 0
            && SupplyTokenClient::new(e, &token).total_supply() == contract_tok_bal;
        let zero_curve_state = curve.tokens_sold == 0 && curve.curve_xlm_net == 0;
        if curve.creator_seed_locked != 0
            || curve.real_xlm_vault <= 0
            || (!zero_curve_state && !all_circulating_burned)
        {
            return Err(LaunchpadError::InvalidCurveState);
        }

        let swept = curve.real_xlm_vault;
        let should_close = all_circulating_burned || contract_tok_bal < FAIR_INITIAL_SUPPLY;
        curve.real_xlm_vault = 0;
        curve.curve_xlm_net = 0;
        curve.tokens_sold = 0;
        e.storage().persistent().set(&curve_key, &curve);
        Self::bump_persistent(e, &curve_key);

        if should_close {
            let closed_key = DataKey::CurveClosed(token.clone());
            e.storage().persistent().set(&closed_key, &true);
            Self::bump_persistent(e, &closed_key);
            e.storage()
                .persistent()
                .remove(&DataKey::PendingJackpotTotal(token.clone()));
        }

        xlm_client.transfer(&this, &treasury, &swept);
        Self::bump_launch_record_ttl(e, &token);
        Ok(swept)
    }

    /// Lets the creator claim unlocked paid seed tokens (100% upon graduation, or after
    /// 7 days if an ungraduated curve never reached graduation) plus `0.3%` bonus vesting
    /// tranches (`20% = 6,000 tokens` every 3 days over 15 days post-graduation).
    pub fn claim_creator_vesting(
        e: &Env,
        creator: Address,
        token: Address,
    ) -> Result<i128, LaunchpadError> {
        creator.require_auth();
        Self::extend_ttl(e);

        let curve_key = DataKey::Curve(token.clone());
        let mut curve: CurveState = e
            .storage()
            .persistent()
            .get(&curve_key)
            .ok_or(LaunchpadError::CurveNotFound)?;
        if curve.creator != creator {
            return Err(LaunchpadError::InvalidCurveState);
        }

        let now = e.ledger().timestamp();
        if !curve.graduated {
            if Self::is_closed_internal(e, &token) {
                return Err(LaunchpadError::InvalidCurveState);
            }
            let launched_at = Self::get_launch(e, token.clone())
                .ok_or(LaunchpadError::CurveNotFound)?
                .timestamp;
            if curve.creator_seed_locked <= 0 || now < launched_at + (7 * 86_400) {
                return Err(LaunchpadError::InvalidCurveState);
            }
            let claimable = curve.creator_seed_locked;
            curve.creator_seed_locked = 0;
            e.storage().persistent().set(&curve_key, &curve);
            Self::bump_persistent(e, &curve_key);

            let this = e.current_contract_address();
            token::Client::new(e, &token).transfer(&this, &creator, &claimable);
            Self::bump_launch_record_ttl(e, &token);
            return Ok(claimable);
        }

        let seed_claimable = curve.creator_seed_locked;
        let elapsed = now.saturating_sub(curve.graduated_at);
        let completed_phases = (elapsed / VESTING_INTERVAL_SECONDS).min(VESTING_PHASES);
        let total_unlocked =
            (curve.creator_vesting_total * (completed_phases as i128)) / (VESTING_PHASES as i128);
        let vest_claimable = total_unlocked - curve.creator_claimed;
        let claimable = seed_claimable + vest_claimable;
        if claimable <= 0 {
            return Err(LaunchpadError::MilestoneNotReached);
        }

        curve.creator_seed_locked = 0;
        curve.creator_claimed += vest_claimable;
        e.storage().persistent().set(&curve_key, &curve);
        Self::bump_persistent(e, &curve_key);

        let this = e.current_contract_address();
        token::Client::new(e, &token).transfer(&this, &creator, &claimable);
        Self::bump_launch_record_ttl(e, &token);

        Ok(claimable)
    }

    /// 1-click stalled launch refund (after 7 days if all external traders exited so
    /// `tokens_sold == creator_seed_locked`): returns creator's net curve XLM stake (`curve_xlm_net`)
    /// to creator, sweeps residual floor fee dust to treasury, and permanently closes the curve.
    pub fn refund_stalled_launch(
        e: &Env,
        creator: Address,
        token: Address,
    ) -> Result<i128, LaunchpadError> {
        creator.require_auth();
        Self::extend_ttl(e);
        if Self::is_closed_internal(e, &token) {
            return Err(LaunchpadError::InvalidCurveState);
        }

        let curve_key = DataKey::Curve(token.clone());
        let mut curve: CurveState = e
            .storage()
            .persistent()
            .get(&curve_key)
            .ok_or(LaunchpadError::CurveNotFound)?;
        if curve.graduated
            || curve.creator != creator
            || curve.creator_seed_locked <= 0
            || !Self::external_tokens_unsellable(&curve)
            || curve.real_xlm_vault <= 0
        {
            return Err(LaunchpadError::InvalidCurveState);
        }

        let launched_at = Self::get_launch(e, token.clone())
            .ok_or(LaunchpadError::CurveNotFound)?
            .timestamp;
        if e.ledger().timestamp() < launched_at.saturating_add(7 * 86_400) {
            return Err(LaunchpadError::InvalidCurveState);
        }

        let creator_refund = curve.curve_xlm_net.min(curve.real_xlm_vault).max(0);
        let fee_dust = curve.real_xlm_vault.saturating_sub(creator_refund);
        curve.creator_seed_locked = 0;
        curve.tokens_sold = 0;
        curve.curve_xlm_net = 0;
        curve.real_xlm_vault = 0;
        e.storage().persistent().set(&curve_key, &curve);
        Self::bump_persistent(e, &curve_key);

        let closed_key = DataKey::CurveClosed(token.clone());
        e.storage().persistent().set(&closed_key, &true);
        Self::bump_persistent(e, &closed_key);
        e.storage()
            .persistent()
            .remove(&DataKey::PendingJackpotTotal(token.clone()));
        e.storage()
            .persistent()
            .remove(&DataKey::ForfeitedJackpot(token.clone()));

        let this = e.current_contract_address();
        let xlm_sac = Self::require_xlm_sac(e)?;
        let treasury = Self::require_treasury(e)?;
        let xlm_client = token::Client::new(e, &xlm_sac);
        if creator_refund > 0 {
            xlm_client.transfer(&this, &creator, &creator_refund);
        }
        if fee_dust > 0 {
            xlm_client.transfer(&this, &treasury, &fee_dust);
        }
        Self::bump_launch_record_ttl(e, &token);
        Ok(creator_refund)
    }

    /// Claims escrowed Spark (+5K) / Crown (+10K) checkpoint jackpots won on the curve
    /// once the token has graduated to Soroswap DEX (cannot be dumped back into `sell_curve`).
    pub fn claim_jackpot(e: &Env, user: Address, token: Address) -> Result<i128, LaunchpadError> {
        user.require_auth();
        Self::extend_ttl(e);

        let curve_key = DataKey::Curve(token.clone());
        let curve: CurveState = e
            .storage()
            .persistent()
            .get(&curve_key)
            .ok_or(LaunchpadError::CurveNotFound)?;
        if !curve.graduated {
            return Err(LaunchpadError::InvalidCurveState);
        }
        if e.ledger().timestamp()
            < curve
                .graduated_at
                .saturating_add(JACKPOT_CLAIM_LOCK_SECONDS)
        {
            return Err(LaunchpadError::MilestoneNotReached);
        }

        let jp_key = DataKey::PendingJackpot(token.clone(), user.clone());
        let amount: i128 = e.storage().persistent().get(&jp_key).unwrap_or(0);
        if amount <= 0 {
            return Err(LaunchpadError::NothingToClaim);
        }

        e.storage().persistent().remove(&jp_key);
        let total_key = DataKey::PendingJackpotTotal(token.clone());
        let total_escrowed: i128 = e.storage().persistent().get(&total_key).unwrap_or(amount);
        let remaining = total_escrowed.saturating_sub(amount);
        if remaining > 0 {
            e.storage().persistent().set(&total_key, &remaining);
            Self::bump_persistent(e, &total_key);
        } else {
            e.storage().persistent().remove(&total_key);
        }

        let this = e.current_contract_address();
        token::Client::new(e, &token).transfer(&this, &user, &amount);
        Self::bump_persistent(e, &curve_key);
        Self::bump_launch_record_ttl(e, &token);

        JackpotClaimedEvent {
            token,
            winner: user,
            amount,
        }
        .publish(e);
        Ok(amount)
    }

    /// Returns the escrowed Spark/Crown jackpot balance waiting for `user` on `token` after graduation.
    pub fn get_pending_jackpot(e: &Env, token: Address, user: Address) -> i128 {
        let key = DataKey::PendingJackpot(token, user);
        if let Some(amount) = e.storage().persistent().get::<DataKey, i128>(&key) {
            Self::bump_persistent(e, &key);
            amount
        } else {
            0
        }
    }

    /// Returns true if an ungraduated curve was permanently closed (refunded, abandoned, or burned out).
    pub fn is_curve_closed(e: &Env, token: Address) -> bool {
        Self::is_closed_internal(e, &token)
    }

    /// Reclaims time-locked Soroswap LP tokens to protocol treasury once the mandatory
    /// 7-year lock (`LP_LOCK_DURATION_SECONDS`) after graduation has fully elapsed.
    pub fn reclaim_expired_lp(e: &Env, token: Address) -> Result<i128, LaunchpadError> {
        Self::extend_ttl(e);

        let curve_key = DataKey::Curve(token.clone());
        let mut curve: CurveState = e
            .storage()
            .persistent()
            .get(&curve_key)
            .ok_or(LaunchpadError::CurveNotFound)?;
        if !curve.graduated || curve.lp_minted <= 0 {
            return Err(LaunchpadError::InvalidCurveState);
        }
        let pair_addr = curve
            .pair
            .clone()
            .ok_or(LaunchpadError::InvalidCurveState)?;

        if e.ledger().timestamp() < curve.graduated_at.saturating_add(LP_LOCK_DURATION_SECONDS) {
            return Err(LaunchpadError::MilestoneNotReached);
        }

        let reclaimed = curve.lp_minted;
        curve.lp_minted = 0;
        e.storage().persistent().set(&curve_key, &curve);
        Self::bump_persistent(e, &curve_key);

        let this = e.current_contract_address();
        let treasury = Self::require_treasury(e)?;
        token::Client::new(e, &pair_addr).transfer(&this, &treasury, &reclaimed);
        Self::bump_launch_record_ttl(e, &token);

        ReclaimLpEvent {
            token,
            pair: pair_addr,
            recipient: treasury,
            lp_amount: reclaimed,
        }
        .publish(e);

        Ok(reclaimed)
    }

    /// Legacy-compatible direct Soroswap launch with explicit supply/decimals (`>= 99.5%` LP burned).
    pub fn launch_token(e: &Env, params: LaunchParams) -> Result<LaunchResult, LaunchpadError> {
        params.creator.require_auth();
        Self::require_not_paused(e)?;

        if params.decimals > 18
            || params.name.is_empty()
            || params.name.len() > 32
            || params.symbol.is_empty()
            || params.symbol.len() > 32
        {
            return Err(LaunchpadError::InvalidMetadata);
        }

        if params.initial_supply <= MIN_INITIAL_SUPPLY
            || params.initial_supply > MAX_INITIAL_SUPPLY
            || params.token_lp_amount <= 0
            || params.xlm_lp_amount < MIN_XLM_LP_STROOPS
            || params.token_lp_amount > params.initial_supply
        {
            return Err(LaunchpadError::InvalidAmount);
        }

        if params
            .token_lp_amount
            .checked_mul(BPS_DENOMINATOR)
            .unwrap_or(0)
            < params
                .initial_supply
                .checked_mul(MIN_LP_ALLOCATION_BPS)
                .unwrap_or(i128::MAX)
        {
            return Err(LaunchpadError::InvalidAmount);
        }

        Self::extend_ttl(e);
        let this = e.current_contract_address();
        let xlm_sac = Self::require_xlm_sac(e)?;
        let treasury = Self::require_treasury(e)?;
        let wasm_hash = Self::require_token_wasm_hash(e)?;
        let burn_address = Self::require_burn_address(e)?;

        let creation_fee = Self::get_creation_fee(e);
        if creation_fee > 0 {
            token::Client::new(e, &xlm_sac).transfer(&params.creator, &treasury, &creation_fee);
        }
        token::Client::new(e, &xlm_sac).transfer(&params.creator, &this, &params.xlm_lp_amount);

        let token_addr = Self::deploy_capped_token(
            e,
            &params.creator,
            &this,
            wasm_hash,
            params.name.clone(),
            params.symbol.clone(),
            params.decimals,
            params.initial_supply,
            params.salt,
            false,
        );

        let token_client = token::Client::new(e, &token_addr);
        let creator_tokens = params.initial_supply - params.token_lp_amount;
        if creator_tokens > 0 {
            token_client.transfer(&this, &params.creator, &creator_tokens);
        }

        let (pair_addr, lp_minted) = Self::seed_soroswap_and_burn_lp(
            e,
            &this,
            &token_addr,
            &xlm_sac,
            &burn_address,
            params.token_lp_amount,
            params.xlm_lp_amount,
        )?;

        let index = Self::get_launch_count(e);
        let record = LaunchRecord {
            index,
            creator: params.creator.clone(),
            token: token_addr.clone(),
            pair: Some(pair_addr.clone()),
            name: params.name,
            symbol: params.symbol,
            decimals: params.decimals,
            initial_supply: params.initial_supply,
            token_lp_amount: params.token_lp_amount,
            xlm_lp_amount: params.xlm_lp_amount,
            lp_minted,
            meta: String::from_str(e, ""),
            ledger: e.ledger().sequence(),
            timestamp: e.ledger().timestamp(),
        };
        Self::save_launch_record(e, index, &token_addr, &record);

        TokenLaunchedEvent {
            creator: params.creator,
            token: token_addr.clone(),
            initial_supply: params.initial_supply,
            xlm_initial: params.xlm_lp_amount,
            is_curve: false,
        }
        .publish(e);

        Ok(LaunchResult {
            token: token_addr,
            pair: Some(pair_addr),
            lp_minted,
        })
    }

    /// 3-tier Burn-to-Chat: permanently burns holder tokens (`>= 50` tokens) via `token.burn()`,
    /// records up to 15 recent messages, and crowns a new `KingShout` when `>= 5,000` tokens
    /// surpass the previous King burn amount.
    pub fn burn_shout(
        e: &Env,
        sender: Address,
        token: Address,
        amount: i128,
        message: String,
    ) -> Result<(), LaunchpadError> {
        sender.require_auth();

        if amount < MIN_SHOUT_BURN {
            return Err(LaunchpadError::InvalidAmount);
        }
        if message.is_empty() || message.len() > MAX_SHOUT_BYTES {
            return Err(LaunchpadError::InvalidMetadata);
        }
        if !e.storage().persistent().has(&DataKey::Curve(token.clone())) {
            return Err(LaunchpadError::CurveNotFound);
        }

        token::Client::new(e, &token).burn(&sender, &amount);

        let ledger = e.ledger().sequence();
        let entry = ShoutRecord {
            sender: sender.clone(),
            amount,
            message: message.clone(),
            ledger,
            timestamp: e.ledger().timestamp(),
        };

        let key = DataKey::TokenShouts(token.clone());
        let existing: Vec<ShoutRecord> = e.storage().persistent().get(&key).unwrap_or(Vec::new(e));
        let mut updated = Vec::new(e);
        let len = existing.len();
        let start = if len >= MAX_SHOUTS_PER_TOKEN {
            len + 1 - MAX_SHOUTS_PER_TOKEN
        } else {
            0
        };
        for i in start..len {
            if let Some(item) = existing.get(i) {
                updated.push_back(item);
            }
        }
        updated.push_back(entry.clone());
        e.storage().persistent().set(&key, &updated);
        Self::bump_persistent(e, &key);

        let mut is_king = false;
        if amount >= KING_SHOUT_MIN_BURN {
            let king_key = DataKey::KingShout(token.clone());
            let now = e.ledger().timestamp();
            let effective_prev = e
                .storage()
                .persistent()
                .get::<DataKey, ShoutRecord>(&king_key)
                .map(|r| {
                    let elapsed_days = now.saturating_sub(r.timestamp) / KING_SHOUT_DECAY_SECONDS;
                    let shift = elapsed_days.min(20) as u32;
                    let decayed = r.amount >> shift;
                    if decayed < KING_SHOUT_MIN_BURN {
                        KING_SHOUT_MIN_BURN
                    } else {
                        decayed
                    }
                })
                .unwrap_or(0);
            if effective_prev == 0
                || amount > effective_prev
                || (amount >= KING_SHOUT_MIN_BURN
                    && effective_prev == KING_SHOUT_MIN_BURN
                    && now.saturating_sub(
                        e.storage()
                            .persistent()
                            .get::<DataKey, ShoutRecord>(&king_key)
                            .map(|r| r.timestamp)
                            .unwrap_or(now),
                    ) >= KING_SHOUT_DECAY_SECONDS)
            {
                e.storage().persistent().set(&king_key, &entry);
                Self::bump_persistent(e, &king_key);
                is_king = true;
            }
        }

        Self::extend_launch_ttl(e, token.clone());
        Self::update_pilot(e, &sender, |p| {
            p.shouts = p.shouts.saturating_add(1);
            p.burns_triggered = p.burns_triggered.saturating_add(1);
            if is_king {
                p.king_shouts = p.king_shouts.saturating_add(1);
            }
        });

        ShoutEvent {
            token,
            sender,
            amount,
            message,
            is_king,
            ledger,
        }
        .publish(e);

        Ok(())
    }

    /// Returns newest-first launches paired with their CurveState in one RPC call.
    pub fn get_market_page(e: &Env, offset: u32, limit: u32) -> Vec<MarketCardRecord> {
        let launches = Self::get_launches(e, offset, limit);
        let mut out = Vec::new(e);
        for record in launches.iter() {
            let mut curve = Vec::new(e);
            if let Some(state) = Self::get_curve(e, record.token.clone()) {
                curve.push_back(state);
            }
            out.push_back(MarketCardRecord { record, curve });
        }
        out
    }

    /// Returns newest-first launches from the persistent on-chain registry.
    pub fn get_launches(e: &Env, offset: u32, limit: u32) -> Vec<LaunchRecord> {
        let total = Self::get_launch_count(e);
        if offset >= total || limit == 0 {
            return Vec::new(e);
        }

        let count = limit.min(MAX_LAUNCH_PAGE_SIZE).min(total - offset);
        let mut out = Vec::new(e);
        for i in 0..count {
            let idx = total - 1 - offset - i;
            let key = DataKey::LaunchByIndex(idx);
            if let Some(record) = e.storage().persistent().get::<DataKey, LaunchRecord>(&key) {
                Self::bump_persistent(e, &key);
                out.push_back(record);
            }
        }
        out
    }

    /// Looks up a launch record by token contract address.
    pub fn get_launch(e: &Env, token: Address) -> Option<LaunchRecord> {
        let idx_key = DataKey::TokenIndex(token);
        let idx: u32 = e.storage().persistent().get(&idx_key)?;
        Self::bump_persistent(e, &idx_key);

        let rec_key = DataKey::LaunchByIndex(idx);
        let record: LaunchRecord = e.storage().persistent().get(&rec_key)?;
        Self::bump_persistent(e, &rec_key);
        Some(record)
    }

    /// Looks up the live bonding curve / graduation / burn-vault state for a token.
    pub fn get_curve(e: &Env, token: Address) -> Option<CurveState> {
        let key = DataKey::Curve(token);
        let curve = e.storage().persistent().get::<DataKey, CurveState>(&key)?;
        Self::bump_persistent(e, &key);
        Some(curve)
    }

    /// Returns total number of tokens launched and indexed through this launchpad.
    pub fn get_launch_count(e: &Env) -> u32 {
        e.storage()
            .instance()
            .get(&DataKey::LaunchCount)
            .unwrap_or(0)
    }

    /// Returns recent on-chain Burn-to-Chat shouts for a token (oldest to newest, max 15).
    pub fn get_shouts(e: &Env, token: Address) -> Vec<ShoutRecord> {
        let key = DataKey::TokenShouts(token);
        if let Some(shouts) = e.storage().persistent().get(&key) {
            Self::bump_persistent(e, &key);
            shouts
        } else {
            Vec::new(e)
        }
    }

    /// Returns the pinned King Shout (highest `burn_shout >= 5,000` tokens), if any.
    pub fn get_king_shout(e: &Env, token: Address) -> Option<ShoutRecord> {
        let key = DataKey::KingShout(token);
        let king = e.storage().persistent().get::<DataKey, ShoutRecord>(&key)?;
        Self::bump_persistent(e, &key);
        Some(king)
    }

    /// Permissionlessly refreshes the launchpad instance TTL for 90 days.
    pub fn extend_ttl(e: &Env) {
        e.storage()
            .instance()
            .extend_ttl(TTL_THRESHOLD, TTL_BUMP_AMOUNT);
    }

    /// Permissionlessly refreshes TTL for a token's registry, curve, shouts, King Shout,
    /// and persistent token balances held by the Launchpad and Soroswap pair.
    pub fn extend_launch_ttl(e: &Env, token: Address) {
        Self::extend_ttl(e);
        if !e
            .storage()
            .persistent()
            .has(&DataKey::TokenIndex(token.clone()))
        {
            return;
        }
        Self::bump_launch_record_ttl(e, &token);

        let this = e.current_contract_address();
        let tok_client = token::Client::new(e, &token);
        let _ = tok_client.balance(&this);
        TokenTtlClient::new(e, &token).extend_ttl();

        let curve_key = DataKey::Curve(token.clone());
        if let Some(curve) = e
            .storage()
            .persistent()
            .get::<DataKey, CurveState>(&curve_key)
        {
            Self::bump_persistent(e, &curve_key);
            if let Some(pair_addr) = curve.pair {
                let _ = tok_client.balance(&pair_addr);
                let _ = token::Client::new(e, &pair_addr).balance(&this);
            }
        }
        let shout_key = DataKey::TokenShouts(token.clone());
        if e.storage().persistent().has(&shout_key) {
            Self::bump_persistent(e, &shout_key);
        }
        let king_key = DataKey::KingShout(token.clone());
        if e.storage().persistent().has(&king_key) {
            Self::bump_persistent(e, &king_key);
        }
        let closed_key = DataKey::CurveClosed(token.clone());
        if e.storage().persistent().has(&closed_key) {
            Self::bump_persistent(e, &closed_key);
        }
        let jp_total_key = DataKey::PendingJackpotTotal(token.clone());
        if e.storage().persistent().has(&jp_total_key) {
            Self::bump_persistent(e, &jp_total_key);
        }
        let forfeited_key = DataKey::ForfeitedJackpot(token.clone());
        if e.storage().persistent().has(&forfeited_key) {
            Self::bump_persistent(e, &forfeited_key);
        }
        let buyback_ts_key = DataKey::BuybackLastTs(token);
        if e.storage().persistent().has(&buyback_ts_key) {
            Self::bump_persistent(e, &buyback_ts_key);
        }
    }

    /// Read configuration methods.
    pub fn get_factory(e: &Env) -> Option<Address> {
        e.storage().instance().get(&DataKey::Factory)
    }

    pub fn get_xlm_sac(e: &Env) -> Option<Address> {
        e.storage().instance().get(&DataKey::XlmSac)
    }

    pub fn get_burn_address(e: &Env) -> Option<Address> {
        e.storage().instance().get(&DataKey::BurnAddress)
    }

    pub fn get_token_wasm_hash(e: &Env) -> Option<BytesN<32>> {
        e.storage().instance().get(&DataKey::TokenWasmHash)
    }

    pub fn get_treasury(e: &Env) -> Option<Address> {
        e.storage().instance().get(&DataKey::Treasury)
    }

    pub fn get_admin(e: &Env) -> Option<Address> {
        e.storage().instance().get(&DataKey::Admin)
    }

    pub fn is_paused(e: &Env) -> bool {
        e.storage()
            .instance()
            .get(&DataKey::LaunchesPaused)
            .unwrap_or(false)
    }

    pub fn get_creation_fee(e: &Env) -> i128 {
        e.storage()
            .instance()
            .get(&DataKey::CreationFee)
            .unwrap_or(CREATION_FEE_STROOPS)
    }

    /// Returns cumulative on-chain telemetry for a pilot wallet (used by Sorobits quests/epigenetics).
    pub fn get_pilot(e: &Env, user: Address) -> PilotRecord {
        let key = DataKey::Pilot(user);
        if let Some(rec) = e.storage().persistent().get::<DataKey, PilotRecord>(&key) {
            Self::bump_persistent(e, &key);
            rec
        } else {
            PilotRecord {
                launches: 0,
                graduations: 0,
                trades: 0,
                volume_xlm_stroops: 0,
                shouts: 0,
                king_shouts: 0,
                burns_triggered: 0,
            }
        }
    }
}

impl Launchpad {
    #[allow(clippy::too_many_arguments)]
    fn deploy_capped_token(
        e: &Env,
        creator: &Address,
        this: &Address,
        wasm_hash: BytesN<32>,
        name: String,
        symbol: String,
        decimals: u32,
        initial_supply: i128,
        salt: BytesN<32>,
        lock_to_curve: bool,
    ) -> Address {
        let mut salt_payload = Bytes::new(e);
        salt_payload.append(&creator.clone().to_xdr(e));
        salt_payload.append(&salt.into());
        let derived_salt = e.crypto().sha256(&salt_payload);

        let ctor_args = (name, symbol, decimals, this.clone(), initial_supply);
        let token_addr = e
            .deployer()
            .with_current_contract(derived_salt)
            .deploy_contract(ContractExecutable::Wasm(wasm_hash), ctor_args);

        if lock_to_curve {
            CurveLockTokenClient::new(e, &token_addr).lock_until_graduated(this);
        }

        // Lock cap permanently by renouncing token mint ownership immediately.
        OwnableClient::new(e, &token_addr).renounce_ownership();
        token_addr
    }

    fn seed_soroswap_and_burn_lp(
        e: &Env,
        this: &Address,
        token_addr: &Address,
        xlm_sac: &Address,
        burn_address: &Address,
        token_lp_amount: i128,
        xlm_lp_amount: i128,
    ) -> Result<(Address, i128), LaunchpadError> {
        let factory = Self::require_factory(e)?;
        let factory_client = SoroswapFactoryClient::new(e, &factory);
        let pair_addr = if factory_client.pair_exists(token_addr, xlm_sac) {
            let existing = factory_client.get_pair(token_addr, xlm_sac);
            let pair_client = SoroswapPairClient::new(e, &existing);
            let (r0, r1) = pair_client.get_reserves();
            // Reject only if LP shares already exist or both sides have non-zero reserves;
            // prevents 1-stroop XLM + `pair.sync()` griefing while token transfers are locked.
            if pair_client.total_supply() > 0 || (r0 > 0 && r1 > 0) {
                return Err(LaunchpadError::PairAlreadySeeded);
            }
            existing
        } else {
            factory_client.create_pair(token_addr, xlm_sac)
        };

        token::Client::new(e, token_addr).transfer(this, &pair_addr, &token_lp_amount);
        token::Client::new(e, xlm_sac).transfer(this, &pair_addr, &xlm_lp_amount);

        let lp_minted = SoroswapPairClient::new(e, &pair_addr).deposit(burn_address);
        Ok((pair_addr, lp_minted))
    }

    fn is_closed_internal(e: &Env, token: &Address) -> bool {
        e.storage()
            .persistent()
            .get(&DataKey::CurveClosed(token.clone()))
            .unwrap_or(false)
    }

    fn execute_buyback_burn_internal(
        e: &Env,
        curve_key: &DataKey,
        curve: &mut CurveState,
        token_addr: &Address,
        caller: Option<&Address>,
    ) -> Result<i128, LaunchpadError> {
        let total_reserve = curve.buyback_xlm_reserve;
        if total_reserve <= 0 {
            return Err(LaunchpadError::MilestoneNotReached);
        }
        let this = e.current_contract_address();
        let xlm_sac = Self::require_xlm_sac(e)?;
        let cooldown_key = DataKey::BuybackLastTs(token_addr.clone());

        // Sweep microscopic sub-0.001 XLM dust cleanly to treasury so reserve never gets stranded.
        if total_reserve < BUYBACK_MIN_DUST_STROOPS {
            let treasury = Self::require_treasury(e)?;
            curve.buyback_xlm_reserve = 0;
            e.storage().persistent().set(curve_key, curve);
            Self::bump_persistent(e, curve_key);
            if e.storage().persistent().has(&cooldown_key) {
                e.storage().persistent().remove(&cooldown_key);
            }
            token::Client::new(e, &xlm_sac).transfer(&this, &treasury, &total_reserve);
            Self::bump_launch_record_ttl(e, token_addr);
            return Ok(0);
        }

        let pair_addr = curve
            .pair
            .clone()
            .ok_or(LaunchpadError::InvalidCurveState)?;
        let pair_client = SoroswapPairClient::new(e, &pair_addr);
        let token0 = pair_client.token_0();
        let (r0, r1) = pair_client.get_reserves();
        let (reserve_xlm, reserve_tok) = if token0 == xlm_sac {
            (r0, r1)
        } else {
            (r1, r0)
        };
        if reserve_xlm <= 0 || reserve_tok <= 0 {
            return Err(LaunchpadError::InvalidCurveState);
        }

        let now = e.ledger().timestamp();
        if let Some(last_ts) = e.storage().persistent().get::<DataKey, u64>(&cooldown_key) {
            if now < last_ts.saturating_add(BUYBACK_COOLDOWN_SECONDS) {
                return Err(LaunchpadError::MilestoneNotReached);
            }
        }

        // Anti-MEV chunking: strictly cap every swap at min(0.25% of pool XLM, 0.80 XLM)
        // with zero bypass so Soroswap's 0.60% round-trip fee makes sandwich attacks negative-EV.
        let max_chunk = ((reserve_xlm * BUYBACK_MAX_CHUNK_BPS) / BPS_DENOMINATOR)
            .clamp(1, BUYBACK_MAX_CHUNK_ABSOLUTE);
        let raw_chunk = total_reserve.min(max_chunk);
        let bounty = if caller.is_some() {
            let raw_bounty = ((raw_chunk * BUYBACK_KEEPER_BOUNTY_BPS) / BPS_DENOMINATOR)
                .min(BUYBACK_MAX_BOUNTY_STROOPS);
            if raw_chunk > raw_bounty.saturating_mul(10) {
                raw_bounty
            } else {
                0
            }
        } else {
            0
        };
        let xlm_in = raw_chunk - bounty;

        // Exact SoroswapPair fee ceiling invariant: fee = ceil(xlm_in * 3 / 1000).
        let fee = (xlm_in as u128)
            .checked_mul(3)
            .ok_or(LaunchpadError::InvalidAmount)?
            .div_ceil(1_000);
        let net_in = (xlm_in as u128)
            .checked_sub(fee)
            .ok_or(LaunchpadError::InvalidAmount)?;
        let numerator = net_in
            .checked_mul(reserve_tok as u128)
            .ok_or(LaunchpadError::InvalidAmount)?;
        let denominator = (reserve_xlm as u128)
            .checked_add(net_in)
            .ok_or(LaunchpadError::InvalidAmount)?;
        let tokens_out = (numerator / denominator) as i128;
        if tokens_out <= 0 {
            return Err(LaunchpadError::InvalidAmount);
        }

        curve.buyback_xlm_reserve = total_reserve - raw_chunk;
        e.storage().persistent().set(curve_key, curve);
        Self::bump_persistent(e, curve_key);
        if curve.buyback_xlm_reserve > 0 {
            e.storage().persistent().set(&cooldown_key, &now);
            Self::bump_persistent(e, &cooldown_key);
        } else if e.storage().persistent().has(&cooldown_key) {
            e.storage().persistent().remove(&cooldown_key);
        }

        let xlm_client = token::Client::new(e, &xlm_sac);
        if let Some(keeper) = caller {
            if bounty > 0 {
                xlm_client.transfer(&this, keeper, &bounty);
            }
            Self::update_pilot(e, keeper, |p| {
                p.burns_triggered = p.burns_triggered.saturating_add(1);
            });
        }
        xlm_client.transfer(&this, &pair_addr, &xlm_in);
        let (a0, a1) = if token0 == xlm_sac {
            (0, tokens_out)
        } else {
            (tokens_out, 0)
        };
        pair_client.swap(&a0, &a1, &this);
        token::Client::new(e, token_addr).burn(&this, &tokens_out);

        let total_supply_after = SupplyTokenClient::new(e, token_addr).total_supply();
        Self::bump_launch_record_ttl(e, token_addr);

        BuybackBurnEvent {
            token: token_addr.clone(),
            xlm_spent: xlm_in,
            tokens_burned: tokens_out,
            total_supply_after,
        }
        .publish(e);

        Ok(tokens_out)
    }

    fn execute_curve_buy(
        e: &Env,
        buyer: &Address,
        token_addr: &Address,
        max_xlm_in: i128,
        min_tokens_out: i128,
        lock_creator_seed: bool,
    ) -> Result<TradeResult, LaunchpadError> {
        if Self::is_closed_internal(e, token_addr) {
            return Err(LaunchpadError::InvalidCurveState);
        }
        let curve_key = DataKey::Curve(token_addr.clone());
        let mut curve: CurveState = e
            .storage()
            .persistent()
            .get(&curve_key)
            .ok_or(LaunchpadError::CurveNotFound)?;
        if curve.graduated {
            return Err(LaunchpadError::InvalidCurveState);
        }

        let quote = Self::compute_buy_quote(&curve, max_xlm_in)?;
        if quote.tokens_out <= 0 || quote.total_xlm_charged > max_xlm_in {
            return Err(LaunchpadError::InvalidAmount);
        }
        if quote.tokens_out < min_tokens_out {
            return Err(LaunchpadError::SlippageExceeded);
        }

        Self::acquire_reentrancy_lock(e)?;

        // Effects: persist updated curve reserves (and mark graduated before graduation calls)
        curve.curve_xlm_net += quote.net_xlm_to_curve;
        curve.real_xlm_vault += quote.net_xlm_to_curve + quote.floor_bonus;
        curve.tokens_sold += quote.tokens_out;

        // One-time 3-Checkpoint Jackpot Ladder (+5K Spark at 250 XLM, +10K Crown at 500 XLM,
        // +25K Graduation Jackpot at 1,000 XLM). Requires >= 10 XLM buy; all awards stay
        // escrowed until 24h post-graduation and are forfeited if the winner sells pre-graduation.
        let mut escrow_bonus: i128 = 0;
        let mut grad_bonus: i128 = 0;
        let mut unclaimed_jp: i128 = 0;
        let qualifies_for_jackpot = quote.total_xlm_charged >= MIN_JACKPOT_BUY_STROOPS;
        if curve.burn_vault_remaining == 0 {
            if curve.curve_xlm_net >= STAGE_1_XLM && curve.burn_milestone_stage < 1 {
                if qualifies_for_jackpot {
                    curve.burn_milestone_stage = 1;
                    escrow_bonus += SPARK_JACKPOT_ALLOC;
                } else if quote.will_graduate {
                    unclaimed_jp += SPARK_JACKPOT_ALLOC;
                }
            }
            if curve.curve_xlm_net >= STAGE_2_XLM && curve.burn_milestone_stage < 2 {
                if qualifies_for_jackpot {
                    curve.burn_milestone_stage = 2;
                    escrow_bonus += CROWN_JACKPOT_ALLOC;
                } else if quote.will_graduate {
                    unclaimed_jp += CROWN_JACKPOT_ALLOC;
                }
            }
            if quote.will_graduate {
                curve.burn_milestone_stage = 2;
                if qualifies_for_jackpot {
                    grad_bonus += GRADUATION_JACKPOT_ALLOC;
                } else {
                    unclaimed_jp += GRADUATION_JACKPOT_ALLOC;
                }
            }
        }

        if lock_creator_seed {
            curve.creator_seed_locked += quote.tokens_out;
        }
        let pre_grad_vault = curve.real_xlm_vault;
        if quote.will_graduate {
            curve.graduated = true;
            curve.graduated_at = e.ledger().timestamp();
            curve.real_xlm_vault = 0;
        } else if escrow_bonus > 0 {
            let jp_key = DataKey::PendingJackpot(token_addr.clone(), buyer.clone());
            let prev_jp: i128 = e.storage().persistent().get(&jp_key).unwrap_or(0);
            e.storage()
                .persistent()
                .set(&jp_key, &(prev_jp + escrow_bonus));
            Self::bump_persistent(e, &jp_key);

            let total_key = DataKey::PendingJackpotTotal(token_addr.clone());
            let prev_total: i128 = e.storage().persistent().get(&total_key).unwrap_or(0);
            e.storage()
                .persistent()
                .set(&total_key, &(prev_total + escrow_bonus));
            Self::bump_persistent(e, &total_key);

            JackpotAwardedEvent {
                token: token_addr.clone(),
                winner: buyer.clone(),
                checkpoint_stage: curve.burn_milestone_stage,
                amount: escrow_bonus,
                escrowed: true,
            }
            .publish(e);
        }
        e.storage().persistent().set(&curve_key, &curve);
        Self::bump_persistent(e, &curve_key);

        let this = e.current_contract_address();
        let xlm_sac = Self::require_xlm_sac(e)?;
        let treasury = Self::require_treasury(e)?;
        let xlm_client = token::Client::new(e, &xlm_sac);
        let tok_client = token::Client::new(e, token_addr);

        xlm_client.transfer(buyer, &this, &quote.total_xlm_charged);
        if quote.treasury_fee > 0 {
            xlm_client.transfer(&this, &treasury, &quote.treasury_fee);
        }
        if !lock_creator_seed {
            tok_client.transfer(&this, buyer, &quote.tokens_out);
        }

        CurveTradeEvent {
            token: token_addr.clone(),
            trader: buyer.clone(),
            is_buy: true,
            xlm_amount: quote.total_xlm_charged,
            token_amount: quote.tokens_out,
            treasury_fee: quote.treasury_fee,
            floor_bonus: quote.floor_bonus,
            curve_xlm_net: curve.curve_xlm_net,
            tokens_sold: curve.tokens_sold,
        }
        .publish(e);

        if quote.will_graduate {
            // Unlock SEP-41 P2P/DEX transfers atomically before seeding Soroswap LP.
            CurveLockTokenClient::new(e, token_addr).unlock_transfers();

            let surplus_bonus = pre_grad_vault.saturating_sub(CURVE_REAL_XLM_GOAL);
            let buyback_reserve = (surplus_bonus * BUYBACK_RESERVE_SHARE_BPS) / BPS_DENOMINATOR;
            let xlm_to_dex = pre_grad_vault - buyback_reserve;

            // Deposit DEX liquidity with LP shares locked inside the Launchpad contract for 7 years.
            let (pair_addr, lp_minted) = Self::seed_soroswap_and_burn_lp(
                e,
                &this,
                token_addr,
                &xlm_sac,
                &this,
                DEX_TOKENS_ALLOC,
                xlm_to_dex,
            )?;

            // Escrow any graduation-turn bonuses (Spark/Crown/Graduation) under the 24h post-graduation lock.
            let total_grad_award = escrow_bonus + grad_bonus;
            if total_grad_award > 0 {
                let jp_key = DataKey::PendingJackpot(token_addr.clone(), buyer.clone());
                let prev_jp: i128 = e.storage().persistent().get(&jp_key).unwrap_or(0);
                e.storage()
                    .persistent()
                    .set(&jp_key, &(prev_jp + total_grad_award));
                Self::bump_persistent(e, &jp_key);

                let total_key = DataKey::PendingJackpotTotal(token_addr.clone());
                let prev_total: i128 = e.storage().persistent().get(&total_key).unwrap_or(0);
                e.storage()
                    .persistent()
                    .set(&total_key, &(prev_total + total_grad_award));
                Self::bump_persistent(e, &total_key);

                JackpotAwardedEvent {
                    token: token_addr.clone(),
                    winner: buyer.clone(),
                    checkpoint_stage: 3,
                    amount: total_grad_award,
                    escrowed: true,
                }
                .publish(e);
            }
            let forfeited_key = DataKey::ForfeitedJackpot(token_addr.clone());
            let forfeited_jp: i128 = e.storage().persistent().get(&forfeited_key).unwrap_or(0);
            if forfeited_jp > 0 {
                e.storage().persistent().remove(&forfeited_key);
            }
            let burn_jp = unclaimed_jp + forfeited_jp;
            if burn_jp > 0 {
                tok_client.burn(&this, &burn_jp);
            }

            // Release the 0.30% Developer / Protocol Ecosystem allocation directly to treasury on graduation.
            if DEV_ECOSYSTEM_ALLOC > 0 {
                tok_client.transfer(&this, &treasury, &DEV_ECOSYSTEM_ALLOC);
            }

            let vault_burn = if BURN_VAULT_TOKENS_ALLOC > 0 {
                curve.burn_vault_remaining / 2
            } else {
                0
            };
            if vault_burn > 0 {
                tok_client.burn(&this, &vault_burn);
            }

            curve.pair = Some(pair_addr.clone());
            curve.lp_minted = lp_minted;
            curve.buyback_xlm_reserve = buyback_reserve;
            curve.burn_vault_remaining -= vault_burn;
            curve.burn_milestone_stage = if curve.burn_vault_remaining > 0 { 1 } else { 2 };

            e.storage().persistent().set(&curve_key, &curve);
            Self::bump_persistent(e, &curve_key);

            // Sync registry record with Soroswap pair & deployed LP metrics
            Self::update_graduated_record(e, token_addr, &pair_addr, xlm_to_dex, lp_minted);

            TokenGraduatedEvent {
                token: token_addr.clone(),
                pair: pair_addr.clone(),
                xlm_deposited: xlm_to_dex,
                tokens_deposited: DEX_TOKENS_ALLOC,
                lp_minted,
                vault_burned: vault_burn,
            }
            .publish(e);

            if vault_burn > 0 {
                let total_supply_after = SupplyTokenClient::new(e, token_addr).total_supply();
                MilestoneBurnEvent {
                    token: token_addr.clone(),
                    stage: 1,
                    burned_amount: vault_burn,
                    total_supply_after,
                }
                .publish(e);
            }

            Self::update_pilot(e, buyer, |p| {
                p.trades = p.trades.saturating_add(1);
                p.volume_xlm_stroops = p.volume_xlm_stroops.saturating_add(quote.total_xlm_charged);
                p.graduations = p.graduations.saturating_add(1);
            });
            if curve.creator != *buyer {
                Self::update_pilot(e, &curve.creator, |p| {
                    p.graduations = p.graduations.saturating_add(1);
                });
            }

            Self::release_reentrancy_lock(e);
            return Ok(TradeResult {
                tokens: quote.tokens_out,
                xlm: quote.total_xlm_charged,
                treasury_fee: quote.treasury_fee,
                floor_bonus: quote.floor_bonus,
                graduated: true,
                pair: Some(pair_addr),
            });
        }

        Self::update_pilot(e, buyer, |p| {
            p.trades = p.trades.saturating_add(1);
            p.volume_xlm_stroops = p.volume_xlm_stroops.saturating_add(quote.total_xlm_charged);
        });
        Self::bump_launch_record_ttl(e, token_addr);
        Self::release_reentrancy_lock(e);

        Ok(TradeResult {
            tokens: quote.tokens_out,
            xlm: quote.total_xlm_charged,
            treasury_fee: quote.treasury_fee,
            floor_bonus: quote.floor_bonus,
            graduated: false,
            pair: None,
        })
    }

    /// 3-Stage Softened Buy Fee: 0.30% (<250 XLM), 0.50% (250..500 XLM), 0.25% (500..1,000 XLM sprint).
    fn fee_bps_buy(curve_xlm_net: i128) -> (i128, i128, i128) {
        if curve_xlm_net < STAGE_1_XLM {
            (
                BUY_TREASURY_EARLY_BPS,
                BUY_FLOOR_EARLY_BPS,
                BUY_TREASURY_EARLY_BPS + BUY_FLOOR_EARLY_BPS,
            )
        } else if curve_xlm_net < STAGE_2_XLM {
            (
                BUY_TREASURY_MID_BPS,
                BUY_FLOOR_MID_BPS,
                BUY_TREASURY_MID_BPS + BUY_FLOOR_MID_BPS,
            )
        } else {
            (
                BUY_TREASURY_SPRINT_BPS,
                BUY_FLOOR_SPRINT_BPS,
                BUY_TREASURY_SPRINT_BPS + BUY_FLOOR_SPRINT_BPS,
            )
        }
    }

    /// 3-Stage Softened Sell Fee: 1.20% (<250 XLM), 1.80% (250..500 XLM), 1.50% (>=500 XLM).
    fn fee_bps_sell(curve_xlm_net: i128) -> (i128, i128, i128) {
        if curve_xlm_net < STAGE_1_XLM {
            (
                SELL_TREASURY_EARLY_BPS,
                SELL_FLOOR_EARLY_BPS,
                SELL_TREASURY_EARLY_BPS + SELL_FLOOR_EARLY_BPS,
            )
        } else if curve_xlm_net < STAGE_2_XLM {
            (
                SELL_TREASURY_MID_BPS,
                SELL_FLOOR_MID_BPS,
                SELL_TREASURY_MID_BPS + SELL_FLOOR_MID_BPS,
            )
        } else {
            (
                SELL_TREASURY_SPRINT_BPS,
                SELL_FLOOR_SPRINT_BPS,
                SELL_TREASURY_SPRINT_BPS + SELL_FLOOR_SPRINT_BPS,
            )
        }
    }

    fn external_tokens_unsellable(curve: &CurveState) -> bool {
        if curve.tokens_sold == curve.creator_seed_locked {
            return true;
        }
        if curve.tokens_sold < curve.creator_seed_locked {
            return false;
        }
        let external_rem = curve.tokens_sold - curve.creator_seed_locked;
        Self::compute_sell_quote(curve, external_rem).is_err()
    }

    fn split_fee(
        gross: i128,
        treasury_bps: i128,
        floor_bps: i128,
    ) -> Result<(i128, i128), LaunchpadError> {
        let g = u128::try_from(gross).map_err(|_| LaunchpadError::InvalidAmount)?;
        let denom = BPS_DENOMINATOR as u128;
        let treasury_fee = if treasury_bps > 0 && g > 0 {
            g.checked_mul(treasury_bps as u128)
                .ok_or(LaunchpadError::InvalidAmount)?
                .div_ceil(denom)
        } else {
            0
        };
        let floor_bonus = if floor_bps > 0 && g > 0 {
            g.checked_mul(floor_bps as u128)
                .ok_or(LaunchpadError::InvalidAmount)?
                .div_ceil(denom)
        } else {
            0
        };
        Ok((treasury_fee as i128, floor_bonus as i128))
    }

    fn compute_buy_quote(curve: &CurveState, max_xlm_in: i128) -> Result<BuyQuote, LaunchpadError> {
        let v_xlm = CURVE_VIRTUAL_XLM_START + curve.curve_xlm_net;
        let v_tok = CURVE_VIRTUAL_TOKEN_START - curve.tokens_sold;
        let remaining_to_goal = CURVE_REAL_XLM_GOAL - curve.curve_xlm_net;
        let remaining_tokens = CURVE_TOKENS_ALLOC - curve.tokens_sold;

        let (t_bps, f_bps, total_bps) = Self::fee_bps_buy(curve.curve_xlm_net);
        let (treasury_fee_full, floor_bonus_full) = Self::split_fee(max_xlm_in, t_bps, f_bps)?;
        let net_full = max_xlm_in - treasury_fee_full - floor_bonus_full;

        if net_full >= remaining_to_goal {
            // Graduation reached: cap XLM charged strictly to remaining goal + proportional stage fee
            let net_xlm_to_curve = remaining_to_goal;
            let (ct_bps, cf_bps, ctotal_bps) = Self::fee_bps_buy(curve.curve_xlm_net);
            let max_fee_room = max_xlm_in - net_xlm_to_curve;
            let denom = (BPS_DENOMINATOR - ctotal_bps) as u128;
            let ideal_gross = ((net_xlm_to_curve as u128)
                .checked_mul(BPS_DENOMINATOR as u128)
                .ok_or(LaunchpadError::InvalidAmount)?
                .checked_add(denom - 1)
                .ok_or(LaunchpadError::InvalidAmount)?
                / denom) as i128;
            let ideal_fee = (ideal_gross - net_xlm_to_curve).min(max_fee_room);
            let total_xlm_charged = net_xlm_to_curve + ideal_fee;
            let treasury_fee =
                ((ideal_fee as u128 * ct_bps as u128) / (ct_bps + cf_bps) as u128) as i128;
            let floor_bonus = ideal_fee - treasury_fee;

            return Ok(BuyQuote {
                total_xlm_charged,
                net_xlm_to_curve,
                treasury_fee,
                floor_bonus,
                tokens_out: remaining_tokens,
                will_graduate: true,
                total_fee_bps: ctotal_bps,
            });
        }

        if net_full <= 0 {
            return Err(LaunchpadError::InvalidAmount);
        }

        let k_cur = (v_xlm as u128)
            .checked_mul(v_tok as u128)
            .ok_or(LaunchpadError::InvalidAmount)?;
        let new_v_xlm = (v_xlm as u128) + (net_full as u128);
        // Round new_v_tok UP so curve invariant strictly holds (>= k_cur)
        let new_v_tok = k_cur.div_ceil(new_v_xlm);
        let tokens_out = (v_tok as u128)
            .checked_sub(new_v_tok)
            .ok_or(LaunchpadError::InvalidAmount)? as i128;
        if tokens_out <= 0 || tokens_out > remaining_tokens {
            return Err(LaunchpadError::InvalidAmount);
        }

        Ok(BuyQuote {
            total_xlm_charged: max_xlm_in,
            net_xlm_to_curve: net_full,
            treasury_fee: treasury_fee_full,
            floor_bonus: floor_bonus_full,
            tokens_out,
            will_graduate: false,
            total_fee_bps: total_bps,
        })
    }

    fn compute_sell_quote(
        curve: &CurveState,
        token_amount: i128,
    ) -> Result<SellQuote, LaunchpadError> {
        let v_xlm = CURVE_VIRTUAL_XLM_START + curve.curve_xlm_net;
        let v_tok = CURVE_VIRTUAL_TOKEN_START - curve.tokens_sold;

        let k_cur = (v_xlm as u128)
            .checked_mul(v_tok as u128)
            .ok_or(LaunchpadError::InvalidAmount)?;
        let new_v_tok = (v_tok as u128) + (token_amount as u128);
        // Round new_v_xlm UP so gross_xlm_out rounds DOWN (never overpays curve)
        let mut new_v_xlm = k_cur.div_ceil(new_v_tok) as i128;
        if new_v_xlm < CURVE_VIRTUAL_XLM_START {
            new_v_xlm = CURVE_VIRTUAL_XLM_START;
        }

        let gross_xlm_out = v_xlm - new_v_xlm;
        if gross_xlm_out <= 0 || gross_xlm_out > curve.curve_xlm_net {
            return Err(LaunchpadError::InvalidAmount);
        }

        let (t_bps, f_bps, total_bps) = Self::fee_bps_sell(curve.curve_xlm_net);
        let (treasury_fee, floor_bonus) = Self::split_fee(gross_xlm_out, t_bps, f_bps)?;
        let net_xlm_out = gross_xlm_out - treasury_fee - floor_bonus;
        if net_xlm_out <= 0 {
            return Err(LaunchpadError::InvalidAmount);
        }

        Ok(SellQuote {
            gross_xlm_out,
            net_xlm_out,
            treasury_fee,
            floor_bonus,
            total_fee_bps: total_bps,
        })
    }

    fn save_launch_record(e: &Env, index: u32, token_addr: &Address, record: &LaunchRecord) {
        e.storage()
            .instance()
            .set(&DataKey::LaunchCount, &(index + 1));
        let idx_rec_key = DataKey::LaunchByIndex(index);
        let tok_idx_key = DataKey::TokenIndex(token_addr.clone());
        e.storage().persistent().set(&idx_rec_key, record);
        Self::bump_persistent(e, &idx_rec_key);
        e.storage().persistent().set(&tok_idx_key, &index);
        Self::bump_persistent(e, &tok_idx_key);
    }

    fn update_graduated_record(
        e: &Env,
        token_addr: &Address,
        pair_addr: &Address,
        xlm_lp_amount: i128,
        lp_minted: i128,
    ) {
        let idx_key = DataKey::TokenIndex(token_addr.clone());
        if let Some(idx) = e.storage().persistent().get::<DataKey, u32>(&idx_key) {
            Self::bump_persistent(e, &idx_key);
            let rec_key = DataKey::LaunchByIndex(idx);
            if let Some(mut record) = e
                .storage()
                .persistent()
                .get::<DataKey, LaunchRecord>(&rec_key)
            {
                record.pair = Some(pair_addr.clone());
                record.xlm_lp_amount = xlm_lp_amount;
                record.lp_minted = lp_minted;
                e.storage().persistent().set(&rec_key, &record);
                Self::bump_persistent(e, &rec_key);
            }
        }
    }

    fn bump_launch_record_ttl(e: &Env, token: &Address) {
        let idx_key = DataKey::TokenIndex(token.clone());
        if let Some(idx) = e.storage().persistent().get::<DataKey, u32>(&idx_key) {
            Self::bump_persistent(e, &idx_key);
            let rec_key = DataKey::LaunchByIndex(idx);
            if e.storage().persistent().has(&rec_key) {
                Self::bump_persistent(e, &rec_key);
            }
        }
    }

    fn require_factory(e: &Env) -> Result<Address, LaunchpadError> {
        e.storage()
            .instance()
            .get(&DataKey::Factory)
            .ok_or(LaunchpadError::NotInitialized)
    }

    fn require_xlm_sac(e: &Env) -> Result<Address, LaunchpadError> {
        e.storage()
            .instance()
            .get(&DataKey::XlmSac)
            .ok_or(LaunchpadError::NotInitialized)
    }

    fn require_token_wasm_hash(e: &Env) -> Result<BytesN<32>, LaunchpadError> {
        e.storage()
            .instance()
            .get(&DataKey::TokenWasmHash)
            .ok_or(LaunchpadError::NotInitialized)
    }

    fn require_burn_address(e: &Env) -> Result<Address, LaunchpadError> {
        e.storage()
            .instance()
            .get(&DataKey::BurnAddress)
            .ok_or(LaunchpadError::NotInitialized)
    }

    fn require_treasury(e: &Env) -> Result<Address, LaunchpadError> {
        e.storage()
            .instance()
            .get(&DataKey::Treasury)
            .ok_or(LaunchpadError::NotInitialized)
    }

    fn require_admin_auth(e: &Env) -> Result<Address, LaunchpadError> {
        let admin: Address = e
            .storage()
            .instance()
            .get(&DataKey::Admin)
            .ok_or(LaunchpadError::NotInitialized)?;
        admin.require_auth();
        Ok(admin)
    }

    fn require_not_paused(e: &Env) -> Result<(), LaunchpadError> {
        let paused: bool = e
            .storage()
            .instance()
            .get(&DataKey::LaunchesPaused)
            .unwrap_or(false);
        if paused {
            return Err(LaunchpadError::LaunchesPaused);
        }
        Ok(())
    }

    fn acquire_reentrancy_lock(e: &Env) -> Result<(), LaunchpadError> {
        if e.storage().temporary().has(&DataKey::ReentrancyLock) {
            return Err(LaunchpadError::InvalidCurveState);
        }
        e.storage().temporary().set(&DataKey::ReentrancyLock, &true);
        Ok(())
    }

    fn release_reentrancy_lock(e: &Env) {
        e.storage().temporary().remove(&DataKey::ReentrancyLock);
    }

    fn bump_persistent(e: &Env, key: &DataKey) {
        e.storage()
            .persistent()
            .extend_ttl(key, TTL_THRESHOLD, TTL_BUMP_AMOUNT);
    }

    fn update_pilot<F: FnOnce(&mut PilotRecord)>(e: &Env, user: &Address, f: F) {
        let key = DataKey::Pilot(user.clone());
        let mut rec = e
            .storage()
            .persistent()
            .get::<DataKey, PilotRecord>(&key)
            .unwrap_or(PilotRecord {
                launches: 0,
                graduations: 0,
                trades: 0,
                volume_xlm_stroops: 0,
                shouts: 0,
                king_shouts: 0,
                burns_triggered: 0,
            });
        f(&mut rec);
        e.storage().persistent().set(&key, &rec);
        Self::bump_persistent(e, &key);
    }
}

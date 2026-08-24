const path = require("node:path");
const { createTestnetWalletFile } = require("./lib/fujiReadiness");

const target = process.env.FUJI_WALLET_FILE || path.resolve(__dirname, "../../.secrets/fuji-relayer.env");
const result = createTestnetWalletFile(target);
console.log(`Created isolated Fuji wallet: ${result.address}`);
console.log(`Credential file (git-ignored): ${result.path}`);
console.log("Fund this address with test AVAX before deployment. The private key is never printed.");

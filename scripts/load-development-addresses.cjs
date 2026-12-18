const fs = require('fs')
const os = require('os')

function getLocalAddresses() {
  const data = JSON.parse(
    // eslint-disable-next-line security/detect-non-literal-fs-filename
    fs.readFileSync(
      `${os.homedir}/.ocean/ocean-contracts/artifacts/address.json`,
      'utf8'
    )
  )
  return data.development
}

function updateEnvFile(keyValuePairs) {
  try {
    let envContent = ''

    if (fs.existsSync('.env')) {
      // Read the contents of the .env file
      envContent = fs.readFileSync('.env', 'utf8')
    } else {
      console.log('.env file not found, creating a new one.')
    }

    const lines = envContent.split('\n')

    keyValuePairs.forEach(({ key, value }) => {
      const index = lines.findIndex((line) => line.startsWith(key + '='))
      if (index !== -1) {
        // Update existing key
        lines[index] = `${key}=${value}`
      } else {
        // Add new key-value pair
        lines.push(`${key}=${value}`)
      }
    })

    // Write the updated content back to the .env file
    fs.writeFileSync('.env', lines.join('\n'))
    console.log('.env file successfully updated.')
  } catch (err) {
    console.error('Error updating .env file:', err)
  }
}

function developmentAddressEnv(addresses) {
  return Object.fromEntries(
    Object.entries({
      NEXT_PUBLIC_NFT_FACTORY_ADDRESS: addresses.ERC721Factory,
      NEXT_PUBLIC_OPF_COMMUNITY_FEE_COLLECTOR_ADDRESS:
        addresses.OPFCommunityFeeCollector,
      NEXT_PUBLIC_FIXED_RATE_EXCHANGE_ADDRESS: addresses.FixedPriceEnterprise,
      NEXT_PUBLIC_DISPENSER_ADDRESS: addresses.Dispenser,
      NEXT_PUBLIC_OCEAN_TOKEN_ADDRESS: addresses.Ocean,
      NEXT_PUBLIC_ROUTER_FACTORY_ADDRESS: addresses.Router,
      NEXT_PUBLIC_ACCESS_LIST_FACTORY_ADDRESS: addresses.AccessListFactory,
      NEXT_PUBLIC_ESCROW_ADDRESS: addresses.EnterpriseEscrow,
      NEXT_PUBLIC_ENTERPRISE_FEE_COLLECTOR_ADDRESS:
        addresses.EnterpriseFeeCollector,
      NEXT_PUBLIC_START_BLOCK: addresses.startBlock
    }).filter(([, value]) => value != null)
  )
}

if (require.main === module) {
  const env = {
    ...developmentAddressEnv(getLocalAddresses()),
    NEXT_PUBLIC_MARKET_DEVELOPMENT: true
  }
  updateEnvFile(Object.entries(env).map(([key, value]) => ({ key, value })))
}

module.exports = { developmentAddressEnv }

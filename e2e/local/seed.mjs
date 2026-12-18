// Publishes local fixtures and verifies indexed DDOs against transaction receipts.
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import {
  Datatoken,
  FixedRateExchange,
  Nft,
  NftFactory,
  ProviderInstance
} from '@oceanprotocol/lib'
import { DDOManager } from '@oceanprotocol/ddo-js'
import { Contract, getAddress, Interface, Wallet, ZeroAddress } from 'ethers'

import constants from './constants.cjs'

const { chainId } = constants

export const MARKET_FEE = '0x43eB6644720CFD8B176DC971C6e8c17331812c04'
const PRICE = '10'
const factoryEvents = new Interface([
  'event NFTCreated(address newTokenAddress, address indexed templateAddress, string tokenName, address indexed admin, string symbol, string tokenURI, bool transferable, address indexed creator)',
  'event TokenCreated(address indexed newTokenAddress, address indexed templateAddress, string name, string symbol, uint256 cap, address creator)'
])
const sha256 = (value) => createHash('sha256').update(value).digest('hex')
const text = (value) => ({
  '@value': value,
  '@direction': 'ltr',
  '@language': 'en'
})

export async function seed({
  contracts,
  deployer,
  provider,
  nodeUrl,
  fixtureUrl
}) {
  const status = await (
    await fetch(nodeUrl + '/', { redirect: 'error' })
  ).json()
  const node = {
    peerId: status.id,
    address: getAddress(status.address)
  }
  const collector = new Contract(
    contracts.EnterpriseFeeCollector,
    [
      'function isTokenAllowed(address) view returns (bool)',
      'function updateToken(address,uint256,uint256,uint256,bool)'
    ],
    deployer
  )
  if (!(await collector.isTokenAllowed(contracts.Ocean))) {
    await (
      await collector.updateToken(
        contracts.Ocean,
        0n,
        10n ** 18n,
        10n ** 15n,
        true
      )
    ).wait()
  }
  const publisher = Wallet.createRandom().connect(provider)
  await (
    await deployer.sendTransaction({ to: publisher.address, value: 10n ** 18n })
  ).wait()
  const config = {
    chainId,
    nodeUri: provider._getConnection().url,
    oceanNodeUri: nodeUrl,
    oceanTokenAddress: contracts.Ocean,
    fixedRateExchangeAddress: contracts.FixedPriceEnterprise,
    dispenserAddress: contracts.Dispenser,
    nftFactoryAddress: contracts.ERC721Factory,
    routerFactoryAddress: contracts.Router,
    EnterpriseFeeCollector: contracts.EnterpriseFeeCollector,
    gasFeeMultiplier: 1.1
  }
  const factory = new NftFactory(
    contracts.ERC721Factory,
    publisher,
    chainId,
    config
  )
  const nftContract = new Nft(publisher, chainId, config)

  async function waitDdo(did) {
    for (let attempt = 0; attempt < 60; attempt++) {
      const response = await fetch(`${nodeUrl}/api/ddo/${did}`, {
        redirect: 'error'
      })
      if (response.ok) {
        const ddo = await response.json()
        if (ddo.indexedMetadata?.stats?.[0]?.prices?.length) return ddo
      }
      await delay(3000)
    }
    const state = await fetch(`${nodeUrl}/api/ddo/state?did=${did}`)
    throw new Error(
      `Fixture was not indexed with a price: ${
        state.status
      } ${await state.text()}`
    )
  }

  async function publish({ name, timeout, priced }) {
    const nftData = {
      name,
      symbol: 'E2E',
      templateIndex: 1,
      tokenURI: '',
      transferable: true,
      owner: publisher.address
    }
    const dtParams = {
      templateIndex: 2,
      minter: publisher.address,
      paymentCollector: publisher.address,
      mpFeeAddress: MARKET_FEE,
      feeToken: contracts.Ocean,
      feeAmount: '0',
      cap: '1000',
      name: `${name} token`,
      symbol: 'E2EDT'
    }
    const created = priced
      ? await factory.createNftWithDatatokenWithFixedRate(nftData, dtParams, {
          fixedRateAddress: contracts.FixedPriceEnterprise,
          baseTokenAddress: contracts.Ocean,
          owner: publisher.address,
          marketFeeCollector: MARKET_FEE,
          baseTokenDecimals: 18,
          datatokenDecimals: 18,
          fixedRate: PRICE,
          marketFee: '0',
          withMint: true
        })
      : await factory.createNftWithDatatokenWithDispenser(nftData, dtParams, {
          dispenserAddress: contracts.Dispenser,
          maxTokens: '1000000000000000000',
          maxBalance: '1000000000000000000',
          withMint: true,
          allowedSwapper: ZeroAddress
        })
    const receipt = await created.wait()
    const events = receipt.logs
      .filter((log) => getAddress(log.address) === contracts.ERC721Factory)
      .map((log) => factoryEvents.parseLog(log))
    const event = (kind) => events.find((log) => log?.name === kind)?.args
    const nftAddress = getAddress(event('NFTCreated').newTokenAddress)
    const datatoken = getAddress(event('TokenCreated').newTokenAddress)

    const files = await ProviderInstance.encrypt(
      {
        nftAddress,
        datatokenAddress: datatoken,
        files: [
          {
            type: 'url',
            url: fixtureUrl,
            method: 'GET'
          }
        ]
      },
      chainId,
      nodeUrl,
      publisher
    )
    const serviceId = sha256(datatoken + files)
    const credentials = { allow: [], deny: [], match_deny: 'any' }
    const now = new Date().toISOString().replace(/\.\d+Z$/, 'Z')
    const ddo = {
      '@context': ['https://www.w3.org/ns/credentials/v2'],
      id: 'did:ope:',
      version: '5.0.0',
      type: ['VerifiableCredential'],
      issuer: publisher.address,
      credentialSubject: {
        chainId,
        nftAddress,
        metadata: {
          created: now,
          updated: now,
          type: 'dataset',
          name,
          description: text('Local Barge e2e fixture'),
          tags: ['market-e2e'],
          author: 'Market e2e',
          license: { name: 'https://example.invalid/license' },
          additionalInformation: { termsAndConditions: true },
          copyrightHolder: '',
          providedBy: ''
        },
        services: [
          {
            id: serviceId,
            type: 'access',
            name: `${name} service`,
            description: text('Local Barge e2e fixture'),
            files,
            datatokenAddress: datatoken,
            serviceEndpoint: nodeUrl,
            timeout,
            state: 0,
            credentials
          }
        ],
        credentials
      }
    }
    ddo.id = DDOManager.getDDOClass(ddo).makeDid(nftAddress, String(chainId))
    const [valid, errors] = await DDOManager.getDDOClass(ddo).validate()
    if (!valid) throw new Error(`Invalid DDO: ${JSON.stringify(errors)}`)
    const encrypted = await ProviderInstance.encrypt(
      ddo,
      chainId,
      nodeUrl,
      publisher
    )
    // Routes indexer decryption through the node peer ID.
    const metadata = await (
      await nftContract.setMetadata(
        nftAddress,
        publisher.address,
        0,
        node.peerId,
        '',
        '0x02',
        encrypted,
        '0x' + sha256(JSON.stringify(ddo)),
        []
      )
    ).wait()

    const indexed = await waitDdo(ddo.id)
    const subject = indexed.credentialSubject
    const stat = indexed.indexedMetadata.stats[0]
    const price = stat.prices[0]
    const same = (a, b) => String(a).toLowerCase() === String(b).toLowerCase()
    if (
      indexed.id !== ddo.id ||
      subject.chainId !== chainId ||
      !same(subject.nftAddress, nftAddress) ||
      subject.services[0].serviceEndpoint !== nodeUrl ||
      !same(subject.services[0].datatokenAddress, datatoken) ||
      !same(stat.datatokenAddress, datatoken) ||
      price.type !== (priced ? 'fixedrate' : 'dispenser') ||
      !same(
        price.contract,
        priced ? contracts.FixedPriceEnterprise : contracts.Dispenser
      )
    ) {
      throw new Error(`Indexed DDO of ${name} differs from its receipts`)
    }
    let fixedRate = {}
    if (priced) {
      const token = new Datatoken(publisher, chainId, config)
      const [{ id }] = await token.getFixedRates(datatoken)
      const exchange = new FixedRateExchange(
        contracts.FixedPriceEnterprise,
        publisher,
        chainId,
        config
      )
      const quote = await exchange.calcBaseInGivenDatatokensOut(id, '1', '0')
      const data = await exchange.getExchange(id)
      if (
        !same(price.exchangeId, id) ||
        !same(data.baseToken, contracts.Ocean) ||
        data.fixedRate !== `${PRICE}.0`
      ) {
        throw new Error('Indexed price differs from the exchange')
      }
      const wei = (value) => {
        const [whole, fraction = ''] = String(value).split('.')
        return (
          BigInt(whole) * 10n ** 18n +
          BigInt(fraction.padEnd(18, '0').slice(0, 18))
        ).toString()
      }
      fixedRate = {
        exchangeId: id,
        price: wei(PRICE),
        quote: wei(quote.baseTokenAmount),
        fees: {
          ocean: wei(quote.oceanFeeAmount),
          market: wei(quote.marketFeeAmount),
          consumeMarket: wei(quote.consumeMarketFeeAmount)
        }
      }
    }
    return {
      did: ddo.id,
      name,
      nft: nftAddress,
      datatoken,
      serviceId,
      timeout,
      createTx: receipt.hash,
      metadataTx: metadata.hash,
      ...fixedRate
    }
  }

  const free = await publish({
    name: 'E2E free dataset',
    timeout: 86400,
    priced: false
  })
  const paid = await publish({
    name: 'E2E paid dataset',
    timeout: 300,
    priced: true
  })
  const token = new Contract(
    contracts.Ocean,
    ['function decimals() view returns (uint8)'],
    provider
  )
  if (Number(await token.decimals()) !== 18) throw new Error('OCEAN decimals')

  return {
    chainId,
    contracts,
    node,
    publisher: publisher.address,
    marketFee: MARKET_FEE,
    fixtureSha256: sha256(
      readFileSync(new URL('./dataset.csv', import.meta.url))
    ),
    assets: { free, paid }
  }
}

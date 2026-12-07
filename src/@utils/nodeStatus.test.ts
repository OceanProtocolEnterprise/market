import axios from 'axios'
import { getNodeOwnerInfo, getNodeStatus } from './nodeStatus'

jest.mock('axios')
// ocean.js pulls in jsonld, which does not load under jsdom; only the logger is used here
jest.mock('@oceanprotocol/lib', () => ({
  LoggerInstance: { log: jest.fn(), error: jest.fn() }
}))
const axiosMock = axios as jest.Mocked<typeof axios>

const nodeUrl = 'https://node.example.com/'
const ownerInfo = {
  imprint: { legalName: 'Example GmbH', url: 'https://example.com' }
}

describe('nodeStatus', () => {
  beforeEach(() => {
    jest.clearAllMocks()
  })

  describe('getNodeStatus', () => {
    it('posts the status command to the node, without a trailing slash', async () => {
      axiosMock.post.mockResolvedValueOnce({ data: { version: '4.2.2' } })

      const status = await getNodeStatus(nodeUrl)

      expect(status).toEqual({ version: '4.2.2' })
      expect(axiosMock.post).toHaveBeenCalledWith(
        'https://node.example.com/directCommand',
        { command: 'status' },
        expect.objectContaining({ timeout: 10_000 })
      )
    })

    it('throws on a response that is not an object', async () => {
      axiosMock.post.mockResolvedValueOnce({ data: 'not json' })

      await expect(getNodeStatus(nodeUrl)).rejects.toThrow(
        'Ocean node status returned an invalid response.'
      )
    })
  })

  describe('getNodeOwnerInfo', () => {
    it('returns ownerInfo from the status command', async () => {
      axiosMock.post.mockResolvedValueOnce({ data: { ownerInfo } })

      await expect(getNodeOwnerInfo(nodeUrl)).resolves.toEqual(ownerInfo)
      expect(axiosMock.get).not.toHaveBeenCalled()
    })

    it('falls back to the root endpoint when status has no ownerInfo', async () => {
      axiosMock.post.mockResolvedValueOnce({ data: { version: '1.5.0' } })
      axiosMock.get.mockResolvedValueOnce({ data: { ownerInfo } })

      await expect(getNodeOwnerInfo(nodeUrl)).resolves.toEqual(ownerInfo)
      expect(axiosMock.get).toHaveBeenCalledWith(
        'https://node.example.com',
        expect.objectContaining({ timeout: 10_000 })
      )
    })

    it('falls back to the root endpoint when the status command fails', async () => {
      axiosMock.post.mockRejectedValueOnce(new Error('404'))
      axiosMock.get.mockResolvedValueOnce({ data: { ownerInfo } })

      await expect(getNodeOwnerInfo(nodeUrl)).resolves.toEqual(ownerInfo)
    })

    it('returns an empty object when no endpoint has ownerInfo', async () => {
      axiosMock.post.mockResolvedValueOnce({ data: {} })
      axiosMock.get.mockResolvedValueOnce({ data: { version: '0.0.1' } })

      await expect(getNodeOwnerInfo(nodeUrl)).resolves.toEqual({})
    })

    it('does not fall back once the request was aborted', async () => {
      const controller = new AbortController()
      controller.abort()
      axiosMock.post.mockRejectedValueOnce(new Error('canceled'))

      await expect(
        getNodeOwnerInfo(nodeUrl, controller.signal)
      ).rejects.toThrow('canceled')
      expect(axiosMock.get).not.toHaveBeenCalled()
    })
  })
})

import { LoggerInstance } from '@oceanprotocol/lib'
import axios from 'axios'

const NODE_REQUEST_TIMEOUT = 10_000

export type NodeOwnerInfo = Record<string, unknown>

function trimNodeUrl(nodeUrl: string): string {
  return nodeUrl.replace(/\/+$/, '')
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

export async function getNodeStatus(
  nodeUrl: string,
  signal?: AbortSignal
): Promise<Record<string, unknown>> {
  const response = await axios.post(
    `${trimNodeUrl(nodeUrl)}/directCommand`,
    { command: 'status' },
    { signal, timeout: NODE_REQUEST_TIMEOUT }
  )

  if (!isPlainObject(response?.data)) {
    throw new Error('Ocean node status returned an invalid response.')
  }

  return response.data
}

// Nodes synced with the community node expose ownerInfo on the status command;
// older enterprise nodes only expose it on the root endpoint.
export async function getNodeOwnerInfo(
  nodeUrl: string,
  signal?: AbortSignal
): Promise<NodeOwnerInfo> {
  try {
    const status = await getNodeStatus(nodeUrl, signal)
    if (isPlainObject(status.ownerInfo)) return status.ownerInfo
  } catch (error) {
    if (signal?.aborted) throw error
    LoggerInstance.log(
      '[getNodeOwnerInfo] status command failed, falling back to root endpoint',
      error
    )
  }

  const response = await axios.get(trimNodeUrl(nodeUrl), {
    signal,
    timeout: NODE_REQUEST_TIMEOUT
  })
  const ownerInfo = response?.data?.ownerInfo
  return isPlainObject(ownerInfo) ? ownerInfo : {}
}

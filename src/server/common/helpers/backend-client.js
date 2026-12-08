import { config } from '#/config/config.js'
import { getServiceToken } from './service-token.js'

export async function getBackendAuthHeaders() {
  if (!config.get('serviceAuth.enabled')) {
    return {}
  }

  const token = await getServiceToken()
  if (!token) {
    return {}
  }

  return { authorization: `Bearer ${token}` }
}

export async function backendRequest(path, { method = 'GET', body } = {}) {
  const baseUrl = config.get('backend.baseUrl').replace(/\/$/, '')
  const headers = await getBackendAuthHeaders()
  const options = { method, headers }
  if (body !== undefined) {
    headers['content-type'] = 'application/json'
    options.body = JSON.stringify(body)
  }
  const response = await fetch(`${baseUrl}${path}`, options)

  if (!response.ok) {
    const error = new Error(
      `Backend request failed with status ${response.status}`
    )
    error.statusCode = response.status
    throw error
  }

  return response.json()
}

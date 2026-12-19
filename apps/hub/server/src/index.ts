import { createLogger } from '@clara/logging'
import { main } from './main.ts'

export { main }

const logger = createLogger('hub')

void main().catch((cause) => {
  const text = cause instanceof Error ? cause.message : String(cause)
  logger.error('fatal', text)
  process.exit(1)
})

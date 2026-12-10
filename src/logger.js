import pino from 'pino'
import { config } from './config.js'

// Logger aplikasi. Log Baileys dipisah lewat child logger dengan level sendiri.
export const logger = pino({
  level: config.logLevel,
  base: undefined,
  timestamp: pino.stdTimeFunctions.isoTime
})

export const baileysLogger = logger.child({ mod: 'baileys' }, { level: process.env.BAILEYS_LOG_LEVEL || 'warn' })

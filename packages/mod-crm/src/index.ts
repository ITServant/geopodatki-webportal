export {
  convertLeadToClient,
  createCrmAccount,
  CreateAccountSchema,
  type CreateAccountInput,
  type CrmSqlClient,
  type ResolvedRate,
  resolveEffectiveRate,
  validateVatFormat,
} from "./accounts.js"
export { default as crmProjectionMigration } from "./migrations/202611191201_crm_projection.js"
export {
  type BackfillFromExistingOptions,
  type BackfillFromExistingResult,
  backfillFromExisting,
  type ExistingDomainRecord,
  type ExistingRecordSource,
} from "./projector/backfill-from-existing.js"
export {
  type CrmProjectionResult,
  type CrmSqlExecutor,
  projectDomainEventToCrm,
} from "./projector/crm-projector.js"
export {
  type PruneGatedActivitiesResult,
  type ReplayOutboxResult,
  pruneGatedActivities,
  replayOutboxToCrm,
} from "./projector/retention-and-replay.js"
export { crmTelemetryProvider } from "./telemetry.js"

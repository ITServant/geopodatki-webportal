import { logger } from "../../src/utils/logging"
import type { EnvGetter } from "../../types/internals"

const localUploadConfig: Record<string, unknown> = {
  // Local provider setup
  // https://docs.strapi.io/dev-docs/plugins/upload
  sizeLimit: 250 * 1024 * 1024, // 250mb in bytes,
}

const prepareAzureStorageConfig = (env: EnvGetter) => {
  const storageAccount = env("STORAGE_ACCOUNT")
  const storageContainerName = env("STORAGE_CONTAINER_NAME")
  const authType = env("STORAGE_AUTH_TYPE", "default")
  const accountKey = env("STORAGE_ACCOUNT_KEY")
  const sasToken = env("STORAGE_ACCOUNT_SAS_TOKEN")

  const baseRequirementsOk = [storageAccount, storageContainerName].every(
    (req) => req != null && req !== ""
  )
  const credentialOk =
    authType === "msi" ||
    (accountKey != null && accountKey !== "") ||
    (sasToken != null && sasToken !== "")

  if (baseRequirementsOk && credentialOk) {
    return {
      provider: "strapi-provider-upload-azure-storage",
      providerOptions: {
        authType,
        account: storageAccount,
        accountKey,
        sasToken,
        containerName: storageContainerName,
        defaultPath: env("STORAGE_DEFAULT_PATH", "uploads"),
        serviceBaseURL: env("STORAGE_URL"),
        cdnBaseURL: env("STORAGE_CDN_URL"),
        defaultCacheControl: env("STORAGE_CACHE_CONTROL"),
        createContainerIfNotExist: env("STORAGE_CREATE_CONTAINER_IF_NOT_EXIST"),
        publicAccessType: env("STORAGE_PUBLIC_ACCESS_TYPE"),
        removeCN: env("REMOVE_CONTAINER_NAME"),
        clientId: env("STORAGE_AZURE_CLIENT_ID"),
      },
    }
  }
}

const prepareS3Config = (env: EnvGetter) => {
  const accessKeyId = env("S3_ACCESS_KEY_ID") || env("AWS_ACCESS_KEY_ID")
  const secretAccessKey =
    env("S3_SECRET_ACCESS_KEY") ||
    env("AWS_ACCESS_SECRET") ||
    env("AWS_SECRET_ACCESS_KEY")
  const region = env("S3_REGION") || env("AWS_REGION") || "us-east-1"
  const bucket = env("S3_BUCKET") || env("AWS_BUCKET")
  const endpoint = env("S3_ENDPOINT") || env("AWS_ENDPOINT")

  const requirements = [accessKeyId, secretAccessKey, bucket]
  const requirementsOk = requirements.every((req) => req != null && req !== "")

  if (requirementsOk) {
    return {
      provider: "aws-s3",
      providerOptions: {
        baseUrl: env("S3_BASE_URL") || env("CDN_URL"),
        rootPath: env("S3_ROOT_PATH") || env("CDN_ROOT_PATH"),
        s3Options: {
          credentials: {
            accessKeyId: accessKeyId!,
            secretAccessKey: secretAccessKey!,
          },
          region,
          forcePathStyle: true,
          ...(endpoint && { endpoint }),
          params: {
            ACL: env("S3_ACL", env("AWS_ACL", "public-read")),
            signedUrlExpires: env(
              "S3_SIGNED_URL_EXPIRES",
              env("AWS_SIGNED_URL_EXPIRES", 15 * 60)
            ),
            Bucket: bucket,
          },
        },
      },
      actionOptions: {
        upload: {},
        uploadStream: {},
        delete: {},
      },
    }
  }
}

export function uploadConfig(env: EnvGetter) {
  const configs = {
    blob: prepareAzureStorageConfig(env),
    s3: prepareS3Config(env),
  }

  if (configs.s3) {
    logger.info("Using S3-compatible (RustFS) storage for uploads.")
  }

  if (configs.blob) {
    logger.info("Using Azure Storage for uploads.")
  }

  if (!configs.blob && !configs.s3) {
    logger.warn(
      "No cloud upload configuration is set. Falling back to local upload provider."
    )
  }

  return {
    config: configs.s3 ?? configs.blob ?? localUploadConfig,
  }
}

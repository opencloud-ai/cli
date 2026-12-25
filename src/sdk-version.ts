/**
 * What a manifest that pins no SDK gets, and what `init` pins: SDK 2.10.0, the
 * OpenCloud 3.0 default (supporting Centrifugo Realtime, containers, queues,
 * email, integrations, and current Function/browser SDK features). A pinned
 * version is never changed.
 */
export const DEFAULT_SDK_VERSION = "2.10.0";

/**
 * The minimum SDK version whose Functions can call containers.
 */
export const CONTAINER_SDK_VERSION = "2.9.0";

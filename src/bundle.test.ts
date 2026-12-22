import { createHash } from "node:crypto";
import {
  mkdtemp,
  mkdir,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import * as tar from "tar";
import {
  buildBundle,
  cliBundleWarnings,
  OPEN_CLOUD_E2E_TEST_MAX_BYTES,
  OPEN_CLOUD_E2E_TEST_PATH,
  serializeBundleManifest,
} from "./bundle.js";

const temporary: string[] = [];

afterEach(async () => {
  await Promise.all(
    temporary
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

async function temporaryDirectory(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), "opencloud-cli-test-"));
  temporary.push(root);
  return root;
}

async function writeManifest(root: string, body: string): Promise<void> {
  await writeFile(
    path.join(root, "opencloud.yaml"),
    `
schemaVersion: 2
appId: aeea1c71-72a3-4b1d-a32e-213900735091
version: test-1
${body.trim()}
`,
  );
}

async function readArchivedManifest(
  root: string,
  archive: Buffer,
): Promise<Record<string, unknown>> {
  const archiveFile = path.join(root, `bundle-${crypto.randomUUID()}.tgz`);
  const extracted = path.join(root, `extracted-${crypto.randomUUID()}`);
  await writeFile(archiveFile, archive);
  await mkdir(extracted);
  await tar.extract({ cwd: extracted, file: archiveFile });
  return JSON.parse(
    await readFile(path.join(extracted, "opencloud.json"), "utf8"),
  ) as Record<string, unknown>;
}

describe("bundle builder", () => {
  it("bundles a container frontend without static files or running image code", async () => {
    const root = await temporaryDirectory();
    await writeFile(path.join(root, "opencloud.yaml"), `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
frontend:
  container: web
containers:
  - name: web
    kind: service
    image: registry.example/web:latest
    service:
      startupProbe: { path: /ready }
      readinessProbe: { path: /ready }
`);
    const bundle = await buildBundle(root, { platformFrontend: true });
    const archived = await readArchivedManifest(root, bundle.archive);
    expect(archived.frontend).toEqual({ container: "web" });
    expect(bundle.manifest.containers?.[0]?.name).toBe("web");
    expect(bundle.manifest.runtime.sdk.version).toBe("2.10.0");
    expect(bundle.files).toEqual(["opencloud.json"]);
  });
  it("gives a manifest that pins no SDK the 2.10.0 default and keeps an explicit pin", async () => {
    const plain = await temporaryDirectory();
    await mkdir(path.join(plain, "frontend"));
    await writeFile(path.join(plain, "frontend", "index.html"), "hello");
    await writeFile(path.join(plain, "opencloud.yaml"), `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
frontend:
  directory: frontend
`);
    const containers = await temporaryDirectory();
    const containerManifest = (pin = "") => `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
frontend:
  container: web
${pin}containers:
  - name: web
    kind: service
    image: registry.example/web:latest
    service:
      startupProbe: { path: /ready }
      readinessProbe: { path: /ready }
`;
    await writeFile(path.join(containers, "opencloud.yaml"), containerManifest());
    const [plainBundle, containerBundle] = await Promise.all([
      buildBundle(plain), buildBundle(containers, { platformFrontend: true }),
    ]);
    expect(plainBundle.manifest.runtime.sdk.version).toBe("2.10.0");
    expect(containerBundle.manifest.runtime.sdk.version).toBe("2.10.0");
    await writeFile(path.join(containers, "opencloud.yaml"), containerManifest("runtime:\n  sdk:\n    version: 2.8.0\n"));
    const pinnedOlder = await buildBundle(containers, { platformFrontend: true });
    expect(pinnedOlder.manifest.runtime.sdk.version).toBe("2.8.0");
    // OpenCloud accepts it, so it is a warning that names the fix.
    expect(cliBundleWarnings(pinnedOlder)).toEqual([{
      code: "CONTAINERS_NEED_SDK_2_9", path: "opencloud.yaml",
      message: "opencloud.yaml declares containers but pins runtime SDK 2.8.0; Functions can call containers only from SDK 2.9.0. Set runtime.sdk.version: 2.9.0 in opencloud.yaml.",
    }]);
    expect(cliBundleWarnings(containerBundle)).toEqual([]);
    expect(cliBundleWarnings(plainBundle)).toEqual([]);
    await writeFile(path.join(plain, "opencloud.yaml"), `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
runtime:
  sdk:
    version: 2.9.0
frontend:
  directory: frontend
`);
    expect((await buildBundle(plain)).manifest.runtime.sdk.version).toBe("2.9.0");
  });

  it("bundles SDK 2.10.0 manifests with public Realtime subscribe, container permissions.realtime, and WS timeouts", async () => {
    const root = await temporaryDirectory();
    await writeFile(path.join(root, "opencloud.yaml"), `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
runtime:
  sdk:
    version: 2.10.0
realtime:
  publicAccess: subscribe
frontend:
  container: web
containers:
  - name: web
    kind: service
    image: registry.example/web:latest
    permissions:
      realtime: true
    service:
      websocketIdleTimeoutSeconds: 300
      websocketMaxDurationSeconds: 86400
      startupProbe: { path: /ready }
      readinessProbe: { path: /ready }
`);
    const bundle = await buildBundle(root, { platformFrontend: true });
    expect(bundle.manifest.runtime.sdk.version).toBe("2.10.0");
    if (bundle.manifest.schemaVersion !== 3) throw new Error("expected v3 manifest");
    expect(bundle.manifest.realtime).toEqual({ publicAccess: "subscribe" });
    expect(bundle.manifest.containers?.[0]?.permissions.realtime).toBe(true);
    const service = bundle.manifest.containers?.[0];
    if (service?.kind !== "service") throw new Error("expected service container");
    expect(service.service.websocketIdleTimeoutSeconds).toBe(300);
    expect(service.service.websocketMaxDurationSeconds).toBe(86400);
    expect(cliBundleWarnings(bundle)).toEqual([]);
  });

  it("omits empty directories so file-only draft reconstruction is byte-identical", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend", "evidence"), { recursive: true });
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeManifest(
      root,
      `frontend:
  directory: frontend`,
    );

    const withEmptyDirectory = await buildBundle(root);
    await rm(path.join(root, "frontend", "evidence"), { recursive: true });
    const reconstructedFromFiles = await buildBundle(root);

    expect(withEmptyDirectory.files).toEqual(reconstructedFromFiles.files);
    expect(withEmptyDirectory.sha256).toBe(reconstructedFromFiles.sha256);
    expect(withEmptyDirectory.archive).toEqual(reconstructedFromFiles.archive);
  });

  it("archives shared public icon aliases and optional Function paths with SDK 2.3", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await mkdir(path.join(root, "functions"));
    await writeFile(path.join(root, "frontend", "icon.png"), Buffer.from([137, 80, 78, 71]));
    await writeFile(path.join(root, "functions", "pixel.ts"), `import { defineFunction, schema } from "@opencloud/server";
throw new Error("must not execute while bundling");
export default defineFunction({ input: schema.unknown(), handler() { return null; } });`);
    await writeFile(path.join(root, "opencloud.yaml"), `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
runtime:
  sdk:
    version: 2.3.0
frontend:
  directory: frontend
functions:
  - name: pixel
    entrypoint: functions/pixel.ts
routes:
  - id: favicon
    path: /favicon.png
    asset: icon.png
    access: public
  - id: apple
    path: /apple-icon.png
    asset: icon.png
    access: public
  - id: pixel
    path: /pixel{.:ext}
    function: pixel
    methods: [GET, HEAD]
`);
    const bundle = await buildBundle(root);
    const archived = await readArchivedManifest(root, bundle.archive);
    expect(archived.routes).toEqual(bundle.manifest.schemaVersion === 3 ? bundle.manifest.routes : []);
    expect(bundle.files.filter(file => file.endsWith("icon.png"))).toEqual(["frontend/icon.png"]);
    expect(archived.runtime).toEqual({ sdk: { version: "2.3.0" } });
    await rm(path.join(root, "frontend", "icon.png"));
    await expect(buildBundle(root)).rejects.toThrow(/asset|file|missing/i);
    await symlink(path.join(root, "functions", "pixel.ts"), path.join(root, "frontend", "icon.png"));
    await expect(buildBundle(root)).rejects.toThrow(/symlink|symbolic/i);
  });

  it("preserves agent tasks and cron timezones in the uploaded archive", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await mkdir(path.join(root, "functions"));
    await writeFile(path.join(root, "frontend", "index.html"), "Campaign check");
    await writeFile(path.join(root, "functions", "record.ts"), 'import { defineFunction, schema } from "@opencloud/server"; export default defineFunction({ input: schema.object({}), handler: () => ({ ok: true }) });');
    await writeFile(path.join(root, "opencloud.yaml"), `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
runtime:
  sdk:
    version: 2.5.0
frontend:
  directory: frontend
functions:
  - name: record
    entrypoint: functions/record.ts
    access: system
cron:
  - name: daily
    schedule: "0 9 * * *"
    timezone: Europe/Prague
    function: record
agentTasks:
  - name: inspect
    title: Check campaigns
    instructions: Inspect the supplied competitor.
    resultFunction: record
    inputSchema:
      type: object
      properties:
        url: { type: string }
      required: [url]
      additionalProperties: false
`);
    const bundle = await buildBundle(root);
    const archived = await readArchivedManifest(root, bundle.archive);
    expect(archived.runtime).toEqual({ sdk: { version: "2.5.0" } });
    expect(archived.agentTasks).toEqual(bundle.manifest.agentTasks);
    expect(archived.agentTasks).toHaveLength(1);
    expect(archived.cron[0].timezone).toBe("Europe/Prague");
  });

  it("defaults versionless manifests to publisher-versioned schema 3", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeFile(
      path.join(root, "opencloud.yaml"),
      `
appId: aeea1c71-72a3-4b1d-a32e-213900735091
frontend:
  directory: frontend
`,
    );

    const bundle = await buildBundle(root);
    const archived = await readArchivedManifest(root, bundle.archive);
    expect(bundle.manifest.schemaVersion).toBe(3);
    expect(bundle.manifest).not.toHaveProperty("version");
    expect(archived.schemaVersion).toBe(3);
    expect(archived).not.toHaveProperty("version");
  });

  it("keeps implicit versioned manifests readable as schema 2", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeFile(
      path.join(root, "opencloud.yaml"),
      `
appId: aeea1c71-72a3-4b1d-a32e-213900735091
version: legacy-1
frontend:
  directory: frontend
`,
    );

    const bundle = await buildBundle(root);
    expect(bundle.manifest).toMatchObject({
      schemaVersion: 2,
      version: "legacy-1",
    });
  });

  it("rejects a release version embedded in schema 3", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeFile(
      path.join(root, "opencloud.yaml"),
      `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
version: forbidden
frontend:
  directory: frontend
`,
    );

    await expect(buildBundle(root)).rejects.toThrow(
      /schema 3 removes the top-level version/,
    );
  });

  it("archives only manifest-reachable files in deterministic order", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend", "assets"), { recursive: true });
    await mkdir(path.join(root, "migrations"));
    await mkdir(path.join(root, "functions", "process"), { recursive: true });
    await mkdir(path.join(root, "functions", "process", "lib"), {
      recursive: true,
    });
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeFile(
      path.join(root, "frontend", "assets", "app.js"),
      'import { opencloud } from "/_opencloud/sdk.js"; void opencloud.app.info();',
    );
    await writeFile(
      path.join(root, "migrations", "0001_notes.sql"),
      "create table notes(id uuid primary key);",
    );
    await writeFile(
      path.join(root, "functions", "process", "index.ts"),
      'import { defineFunction, schema } from "@opencloud/server"; import "./shared.ts"; export default defineFunction({ input: schema.object({}), handler: () => ({ ok: true }) });',
    );
    await writeFile(
      path.join(root, "functions", "process", "shared.ts"),
      "export const value = 1;",
    );
    await writeFile(
      path.join(root, "functions", "process", "lib", "index.ts"),
      "export const helper = true;",
    );
    await writeFile(path.join(root, "BRIEF.md"), "author instructions");
    await writeFile(path.join(root, "AGENT_REPORT.md"), "first report");
    await writeFile(
      path.join(root, "smoke.mjs"),
      "throw new Error('test only')",
    );
    await writeFile(path.join(root, "unreachable.txt"), "not runtime input");
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
  spa: true
migrations:
  - id: 0001_notes
    file: migrations/0001_notes.sql
functions:
  - name: process
    entrypoint: functions/process/index.ts
`,
    );

    const first = await buildBundle(root);
    expect(first.manifest.migrations[0]?.sha256).toMatch(/^[a-f0-9]{64}$/);
    // CLI 3.32's OpenCloud 3.0 default.
    expect(first.manifest.runtime).toEqual({
      sdk: {
        version: "2.10.0",
      },
    });
    expect(first.files).toEqual([
      "frontend/assets/app.js",
      "frontend/index.html",
      "functions/process/index.ts",
      "functions/process/lib/index.ts",
      "functions/process/shared.ts",
      "migrations/0001_notes.sql",
      "opencloud.json",
    ]);
    expect(first.sourceManifest).toBe("opencloud.yaml");
    expect(first.sourceFiles).toEqual([
      "frontend/assets/app.js",
      "frontend/index.html",
      "functions/process/index.ts",
      "functions/process/lib/index.ts",
      "functions/process/shared.ts",
      "migrations/0001_notes.sql",
      "opencloud.yaml",
    ]);
    expect(first.sourceFiles).not.toContain("opencloud.json");
    expect(first.warnings).toEqual([]);

    await writeFile(path.join(root, "AGENT_REPORT.md"), "updated report");
    const second = await buildBundle(root);
    expect(second.files).toEqual(first.files);
    expect(second.sha256).toBe(first.sha256);

    const archiveFile = path.join(root, "archive.tgz");
    await writeFile(archiveFile, first.archive);
    const archivedFiles: string[] = [];
    await tar.list({
      file: archiveFile,
      onentry: (entry) => {
        if (entry.type === "File") archivedFiles.push(entry.path);
      },
    });
    expect(archivedFiles.sort()).toEqual(first.files);
    expect(await readArchivedManifest(root, first.archive)).not.toHaveProperty(
      "queues",
    );
    expect(await readArchivedManifest(root, first.archive)).not.toHaveProperty(
      "integrations",
    );
  });

  it("validates and archives Web Push configuration and its app icon", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend", "icons"), { recursive: true });
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeFile(
      path.join(root, "frontend", "icons", "notification.png"),
      "synthetic-png",
    );
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
runtime:
  sdk:
    version: 2.1.0
notifications:
  webPush: true
  icon: /icons/notification.png
`,
    );

    const bundle = await buildBundle(root);
    const archived = await readArchivedManifest(root, bundle.archive);

    expect(bundle.manifest.notifications).toEqual({
      webPush: true,
      icon: "/icons/notification.png",
    });
    expect(bundle.files).toContain("frontend/icons/notification.png");
    expect(archived.notifications).toEqual(bundle.manifest.notifications);
  });

  it("validates and archives declared background queues", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await mkdir(path.join(root, "functions", "process-work"), {
      recursive: true,
    });
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeFile(
      path.join(root, "functions", "process-work", "index.ts"),
      'import { defineFunction, schema } from "@opencloud/server"; export default defineFunction({ input: schema.object({}), handler: ({ job }) => ({ job }) });',
    );
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
functions:
  - name: process-work
    entrypoint: functions/process-work/index.ts
    access: system
queues:
  - name: work
    function: process-work
    concurrency: 2
`,
    );

    const bundle = await buildBundle(root);
    const archived = await readArchivedManifest(root, bundle.archive);

    expect(bundle.manifest.queues).toEqual([
      expect.objectContaining({
        name: "work",
        function: "process-work",
        concurrency: 2,
      }),
    ]);
    expect(archived.queues).toEqual(bundle.manifest.queues);
  });

  it("validates and archives declared HubSpot CRM integrations", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
integrations:
  crm:
    provider: hubspot-crm
    account: app
    cardinality: one
    capabilities:
      - crm.contacts.read
      - crm.contacts.write
`,
    );

    const bundle = await buildBundle(root);
    const archived = await readArchivedManifest(root, bundle.archive);

    expect(bundle.manifest.integrations.crm).toEqual({
      provider: "hubspot-crm",
      account: "app",
      cardinality: "one",
      capabilities: ["crm.contacts.read", "crm.contacts.write"],
    });
    expect(archived.integrations).toEqual(bundle.manifest.integrations);
  });

  it("validates and archives Google reporting integrations with SDK 2.2", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
runtime:
  sdk:
    version: 2.2.0
integrations:
  analytics:
    provider: google-analytics
    account: app
    capabilities:
      - analytics.reports.read
  search:
    provider: google-search-console
    account: app
    capabilities:
      - search.performance.read
  ads:
    provider: google-ads
    account: app
    capabilities:
      - ads.reporting.read
`,
    );

    const bundle = await buildBundle(root);
    const archived = await readArchivedManifest(root, bundle.archive);

    expect(bundle.manifest.runtime.sdk.version).toBe("2.2.0");
    expect(bundle.manifest.integrations).toMatchObject({
      analytics: {
        provider: "google-analytics",
        capabilities: ["analytics.reports.read"],
      },
      search: {
        provider: "google-search-console",
        capabilities: ["search.performance.read"],
      },
      ads: {
        provider: "google-ads",
        capabilities: ["ads.reporting.read"],
      },
    });
    expect(archived.integrations).toEqual(bundle.manifest.integrations);
  });

  it("validates and archives a published integration contract with SDK 2.6", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await mkdir(path.join(root, "functions"));
    await writeFile(path.join(root, "frontend", "index.html"), "Acme CRM gateway");
    for (const name of ["contacts-list", "contacts-sync", "oauth-exchange"]) {
      await writeFile(
        path.join(root, "functions", `${name}.ts`),
        'import { defineFunction, schema } from "@opencloud/server"; export default defineFunction({ input: schema.object({}), handler: () => ({ ok: true }) });',
      );
    }
    const manifest = (sdkVersion: string, listAccess = "system") => `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
runtime:
  sdk:
    version: ${sdkVersion}
frontend:
  directory: frontend
functions:
  - name: contacts-list
    entrypoint: functions/contacts-list.ts
    access: ${listAccess}
  - name: contacts-sync
    entrypoint: functions/contacts-sync.ts
    access: system
  - name: oauth-exchange
    entrypoint: functions/oauth-exchange.ts
    access: system
provides:
  integration:
    name: acme-crm
    title: Acme CRM
    description: Contacts from Acme CRM.
    authorization:
      type: oauth2
      authorizationUrl: https://login.acme.example/oauth/authorize
      clientId: opencloud-acme
      scopes: [contacts.read]
      exchange: oauth-exchange
    capabilities:
      - name: contacts.read
        description: Read contacts
    operations:
      - name: contacts.list
        capability: contacts.read
        function: contacts-list
        description: List contacts.
        fake: { contacts: [{ id: c_1, name: Ada Lovelace }] }
    sync:
      function: contacts-sync
      schedule: "*/15 * * * *"
    events:
      - type: contact.created
        capability: contacts.read
        description: A contact was created.
        fake: { contactId: c_1 }
`;
    await writeFile(path.join(root, "opencloud.yaml"), manifest("2.6.0"));

    const bundle = await buildBundle(root);
    const archived = await readArchivedManifest(root, bundle.archive);
    expect(bundle.manifest.schemaVersion === 3 && bundle.manifest.provides)
      .toMatchObject({
        integration: {
          name: "acme-crm",
          authorization: {
            type: "oauth2",
            pkce: true,
            accessToken: "OAUTH_ACCESS_TOKEN",
          },
          credentials: [],
          sync: { function: "contacts-sync", schedule: "*/15 * * * *" },
        },
      });
    expect(archived.provides).toEqual(
      bundle.manifest.schemaVersion === 3 ? bundle.manifest.provides : null,
    );
    expect(archived.runtime).toEqual({ sdk: { version: "2.6.0" } });

    await writeFile(path.join(root, "opencloud.yaml"), manifest("2.5.0"));
    await expect(buildBundle(root)).rejects.toThrow(/SDK version 2\.6\.0/);
    await writeFile(path.join(root, "opencloud.yaml"), manifest("2.6.0", "user"));
    await expect(buildBundle(root)).rejects.toThrow(/must declare access: system/);
  });

  it("validates custom integration slots on the default SDK", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await mkdir(path.join(root, "functions"));
    await writeFile(path.join(root, "frontend", "index.html"), "Contacts");
    await writeFile(
      path.join(root, "functions", "on-contact.ts"),
      'import { defineFunction, schema } from "@opencloud/server"; export default defineFunction({ input: schema.unknown(), handler: () => ({ ok: true }) });',
    );
    const manifest = (callingUserEvents = "") => `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
frontend:
  directory: frontend
functions:
  - name: on-contact
    entrypoint: functions/on-contact.ts
    access: system
integrations:
  crm:
    provider: custom
    integration: acme-crm
    account: app
    capabilities: [contacts.read]
    events:
      function: on-contact
      types: [contact.created]
  my_crm:
    provider: custom
    integration: acme-crm
    account: calling_user
    capabilities: [contacts.read]
${callingUserEvents}`;
    await writeFile(path.join(root, "opencloud.yaml"), manifest());

    const bundle = await buildBundle(root);
    const archived = await readArchivedManifest(root, bundle.archive);
    expect(bundle.manifest.runtime.sdk.version).toBe("2.10.0");
    expect(bundle.manifest.integrations).toEqual({
      crm: {
        provider: "custom",
        integration: "acme-crm",
        account: "app",
        cardinality: "one",
        capabilities: ["contacts.read"],
        events: { function: "on-contact", types: ["contact.created"] },
      },
      my_crm: {
        provider: "custom",
        integration: "acme-crm",
        account: "calling_user",
        cardinality: "one",
        capabilities: ["contacts.read"],
      },
    });
    expect(archived.integrations).toEqual(bundle.manifest.integrations);

    await writeFile(
      path.join(root, "opencloud.yaml"),
      manifest("    events:\n      function: on-contact\n"),
    );
    await expect(buildBundle(root)).rejects.toThrow(/require account: app/);
  });

  it("never archives local .opencloud development metadata", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, ".opencloud"));
    await writeFile(path.join(root, "index.html"), "hello");
    await writeFile(
      path.join(root, ".opencloud", "dev.json"),
      JSON.stringify({ sessionId: "bearer-capability" }),
    );
    await writeManifest(
      root,
      `
frontend:
  directory: .
`,
    );

    const bundle = await buildBundle(root);
    expect(bundle.files).toContain("index.html");
    expect(bundle.files.some((file) => file.startsWith(".opencloud/"))).toBe(
      false,
    );
  });

  it("warns about conventional migrations and Functions omitted from the manifest", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await mkdir(path.join(root, "migrations"));
    await mkdir(path.join(root, "functions", "forgotten"), {
      recursive: true,
    });
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeFile(
      path.join(root, "migrations", "0002_forgotten.sql"),
      "select 1;",
    );
    await writeFile(
      path.join(root, "functions", "forgotten", "index.ts"),
      "export {};",
    );
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
migrations: []
functions: []
`,
    );

    const bundle = await buildBundle(root);
    expect(bundle.warnings).toEqual([
      expect.objectContaining({
        code: "FRONTEND_SDK_NOT_REFERENCED",
        path: "frontend",
      }),
      expect.objectContaining({
        code: "UNDECLARED_FUNCTION_ENTRYPOINT",
        path: "functions/forgotten/index.ts",
      }),
      expect.objectContaining({
        code: "UNDECLARED_MIGRATION_FILE",
        path: "migrations/0002_forgotten.sql",
      }),
    ]);
    expect(bundle.files).not.toContain("migrations/0002_forgotten.sql");
    expect(bundle.files).not.toContain("functions/forgotten/index.ts");
  });

  it("accepts the explicit installed SDK pin", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
runtime:
  sdk:
    version: 2.0.0
`,
    );

    const bundle = await buildBundle(root);
    expect(bundle.manifest.runtime).toEqual({
      sdk: {
        version: "2.0.0",
      },
    });
  });

  it("can stamp a release-specific system-app version without editing source", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
`,
    );

    const bundle = await buildBundle(root, {
      version: "platform-1.2.3-docs.1",
    });

    expect(bundle.manifest.version).toBe("platform-1.2.3-docs.1");
  });

  it("rejects paths that escape the app before reading them", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
migrations:
  - id: 0001_escape
    file: ../outside.sql
`,
    );

    await expect(buildBundle(root)).rejects.toThrow(
      "Migration file cannot escape the app bundle",
    );
  });

  it("reserves the canonical manifest path from declared runtime inputs", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
migrations:
  - id: 0001_manifest
    file: opencloud.yaml
`,
    );

    await expect(buildBundle(root)).rejects.toThrow(
      "conflicts with the canonical opencloud.json",
    );
  });

  it("rejects symlinks in selected trees and declared path components", async () => {
    const root = await temporaryDirectory();
    const outside = await temporaryDirectory();
    await writeFile(path.join(outside, "index.html"), "outside");
    await mkdir(path.join(root, "frontend"));
    await symlink(
      path.join(outside, "index.html"),
      path.join(root, "frontend", "index.html"),
    );
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
`,
    );

    await expect(buildBundle(root)).rejects.toThrow(
      "App bundles cannot contain symlinks: frontend/index.html",
    );

    await rm(path.join(root, "frontend"), { recursive: true });
    await symlink(outside, path.join(root, "frontend"), "dir");
    await expect(buildBundle(root)).rejects.toThrow(
      "Frontend directory frontend cannot traverse a symlink",
    );
  });

  it("fails when a declared input is missing", async () => {
    const root = await temporaryDirectory();
    await mkdir(path.join(root, "frontend"));
    await writeFile(path.join(root, "frontend", "index.html"), "hello");
    await mkdir(path.join(root, "functions", "missing"), { recursive: true });
    await writeManifest(
      root,
      `
frontend:
  directory: frontend
functions:
  - name: missing
    entrypoint: functions/missing/index.ts
`,
    );

    await expect(buildBundle(root)).rejects.toThrow(
      "Function entrypoint functions/missing/index.ts does not exist",
    );
  });
});

describe("conventional OpenCloud E2E tests", () => {
  const validE2eSource = `import { expect, test } from "@opencloud/test";

test("creates a record through the UI", async ({ ownerPage }) => {
  await ownerPage.getByRole("button", { name: "Add item" }).click();
  await expect(ownerPage.getByRole("status")).toHaveText("Item added");
});
`;

  it("keeps legacy bundles unchanged when the conventional spec is absent", async () => {
    const directory = await e2eFixture();

    const bundle = await buildBundle(directory);

    expect(bundle.e2eTest).toBeUndefined();
    expect(bundle.files).not.toContain(OPEN_CLOUD_E2E_TEST_PATH);
    expect(bundle.sourceFiles).not.toContain(OPEN_CLOUD_E2E_TEST_PATH);
  });

  it("includes a valid conventional spec and exposes bounded immutable metadata", async () => {
    const directory = await e2eFixture(validE2eSource);

    const first = await buildBundle(directory);
    const second = await buildBundle(directory);

    expect(first.files).toContain(OPEN_CLOUD_E2E_TEST_PATH);
    expect(first.sourceFiles).toContain(OPEN_CLOUD_E2E_TEST_PATH);
    expect(first.e2eTest).toEqual({
      path: OPEN_CLOUD_E2E_TEST_PATH,
      source: validE2eSource,
      sha256: createHash("sha256").update(validE2eSource).digest("hex"),
    });
    expect(second.sha256).toBe(first.sha256);
    expect(second.archive).toEqual(first.archive);
    expect(second.e2eTest).toEqual(first.e2eTest);
  });

  it.each([".", "tests"])(
    "rejects an E2E spec inside public frontend directory %s",
    async (frontendDirectory) => {
      const directory = await e2eFixture(validE2eSource);
      await writeManifest(
        directory,
        `
frontend:
  directory: ${frontendDirectory}
  spa: true
runtime:
  sdk:
    version: 2.0.0
`,
      );

      await expect(buildBundle(directory)).rejects.toThrow(
        /must stay outside frontend\.directory/,
      );
    },
  );

  it("rejects a spec over the bounded source size", async () => {
    const oversized = `${validE2eSource}\n/*${"x".repeat(OPEN_CLOUD_E2E_TEST_MAX_BYTES)}*/`;
    const directory = await e2eFixture(oversized);

    await expect(buildBundle(directory)).rejects.toThrow(
      new RegExp(`exceeds ${OPEN_CLOUD_E2E_TEST_MAX_BYTES} bytes`),
    );
  });

  it.each([
    [
      "a package subpath",
      'import { test } from "@opencloud/test/fixtures";\ntest("flow", async () => {});\n',
    ],
    [
      "an unrelated package",
      'import { test } from "@playwright/test";\ntest("flow", async () => {});\n',
    ],
    [
      "a default import",
      'import test from "@opencloud/test";\ntest("flow", async () => {});\n',
    ],
    [
      "a second import",
      'import { test, expect } from "@opencloud/test";\nimport value from "./helper.js";\ntest("flow", async () => expect(value));\n',
    ],
  ])("rejects %s instead of the exact test import", async (_label, source) => {
    const directory = await e2eFixture(source);

    await expect(buildBundle(directory)).rejects.toThrow(
      /exactly one named import from "@opencloud\/test"/,
    );
  });

  it("requires the named test import", async () => {
    const directory = await e2eFixture(
      'import { expect } from "@opencloud/test";\nexpect(true).toBe(true);\n',
    );

    await expect(buildBundle(directory)).rejects.toThrow(
      /must import exactly test and expect from "@opencloud\/test"/,
    );
  });

  it("requires at least one test declaration", async () => {
    const directory = await e2eFixture(
      'import { test, expect } from "@opencloud/test";\ntest.describe("items", () => expect(items));\n',
    );

    await expect(buildBundle(directory)).rejects.toThrow(
      /must declare at least one test/,
    );
  });

  it.each([
    ["test.skip", "test.skip"],
    ["test.only", "test.only"],
    ["test.describe.skip", "test.describe.skip"],
    ["test.describe.only", "test.describe.only"],
  ])("rejects %s", async (_label, call) => {
    const directory = await e2eFixture(
      `import { test, expect } from "@opencloud/test";\n${call}("flow", async () => expect(true));\ntest("required", async () => expect(true));\n`,
    );

    await expect(buildBundle(directory)).rejects.toThrow(
      /cannot use skip or only/,
    );
  });

  it.each([
    ["fetch", "await fetch('/items')"],
    ["XMLHttpRequest", "new XMLHttpRequest()"],
    ["browser evaluation", "await ownerPage.evaluate(() => true)"],
    [
      "locator evaluation",
      "await ownerPage.locator('main').evaluateAll(() => [])",
    ],
    ["network routing", "await ownerPage.route('**/*', () => {})"],
    ["direct navigation", "await ownerPage.goto('https://example.test')"],
    ["request context", "await request.get('/items')"],
    ["backend route", 'const backend = "/rest/v1/items"'],
  ])("rejects direct %s access", async (_label, expression) => {
    const directory = await e2eFixture(
      `import { test, expect } from "@opencloud/test";\ntest("flow", async ({ ownerPage, request }) => { ${expression}; expect(ownerPage); });\n`,
    );

    await expect(buildBundle(directory)).rejects.toThrow(
      /cannot (?:use|access)/,
    );
  });
});

describe("persistent volume manifests", () => {
  it("bundles a schemaVersion 3 service declaring one persistent volume and rejects maxInstances > 1", async () => {
    const directory = await temporaryDirectory();
    await mkdir(path.join(directory, "frontend"), { recursive: true });
    await writeFile(path.join(directory, "frontend/index.html"), "<!doctype html><title>Vol</title>");
    await writeFile(
      path.join(directory, "opencloud.yaml"),
      `schemaVersion: 3
appId: 11111111-1111-4111-8111-111111111111
frontend:
  directory: frontend
runtime:
  sdk:
    version: 2.9.0
containers:
  - name: web
    kind: service
    image: cr.opencloud.ai/apps/11111111-1111-4111-8111-111111111111/web@sha256:${"a".repeat(64)}
    service:
      port: 8080
      startupProbe:
        path: /health
      readinessProbe:
        path: /health
      scaling:
        minInstances: 0
        maxInstances: 1
    volumes:
      - name: app-data
        mountPath: /home/node
        sizeGiB: 10
`,
    );
    const bundle = await buildBundle(directory);
    expect(bundle.manifest.containers?.[0]?.kind).toBe("service");
    if (bundle.manifest.containers?.[0]?.kind === "service") {
      expect(bundle.manifest.containers[0].volumes).toEqual([
        { name: "app-data", mountPath: "/home/node", sizeGiB: 10 },
      ]);
    }

    await writeFile(
      path.join(directory, "opencloud.yaml"),
      `schemaVersion: 3
appId: 11111111-1111-4111-8111-111111111111
frontend:
  directory: frontend
runtime:
  sdk:
    version: 2.9.0
containers:
  - name: web
    kind: service
    image: cr.opencloud.ai/apps/11111111-1111-4111-8111-111111111111/web@sha256:${"a".repeat(64)}
    service:
      port: 8080
      startupProbe:
        path: /health
      readinessProbe:
        path: /health
      scaling:
        minInstances: 0
        maxInstances: 2
    volumes:
      - name: app-data
        mountPath: /home/node
        sizeGiB: 10
`,
    );
    await expect(buildBundle(directory)).rejects.toThrow(/scaling\.maxInstances to 1/);
  });

  it("bundles a schemaVersion 3 rolling-deploy manifest with private app network, dependsOn, worker TCP probe, and scaling rules", async () => {
    const directory = await temporaryDirectory();
    await mkdir(path.join(directory, "frontend"), { recursive: true });
    await writeFile(path.join(directory, "frontend/index.html"), "<!doctype html><title>Net</title>");
    await writeFile(
      path.join(directory, "opencloud.yaml"),
      `schemaVersion: 3
appId: 11111111-1111-4111-8111-111111111111
frontend:
  directory: frontend
deploy:
  containerStrategy: rolling
runtime:
  sdk:
    version: 2.9.0
containers:
  - name: db
    kind: worker
    image: cr.opencloud.ai/apps/11111111-1111-4111-8111-111111111111/db@sha256:${"a".repeat(64)}
    stopSignal: SIGINT
    stopGraceSeconds: 60
    network:
      enabled: true
      ports:
        - port: 5432
          protocol: tcp
    volumes:
      - name: pgdata
        mountPath: /var/lib/postgresql/data
        sizeGiB: 10
    worker:
      replicas: 1
      maxReplicas: 1
      readinessProbe:
        tcpPort: 5432
        timeoutSeconds: 3
  - name: api
    kind: service
    image: cr.opencloud.ai/apps/11111111-1111-4111-8111-111111111111/api@sha256:${"b".repeat(64)}
    network:
      enabled: true
    dependsOn:
      - name: db
        condition: ready
    service:
      port: 8080
      startupProbe:
        path: /health
      readinessProbe:
        path: /health
      scaling:
        minInstances: 1
        maxInstances: 4
        rules:
          - type: cpu
            thresholdPercent: 70
`,
    );
    const bundle = await buildBundle(directory);
    expect(bundle.manifest.deploy?.containerStrategy).toBe("rolling");
    expect(bundle.manifest.containers?.length).toBe(2);
    const [db, api] = bundle.manifest.containers ?? [];
    expect(db?.kind).toBe("worker");
    if (db?.kind === "worker") {
      expect(db.network).toEqual({ enabled: true, ports: [{ port: 5432, protocol: "tcp" }] });
      expect(db.stopSignal).toBe("SIGINT");
      expect(db.stopGraceSeconds).toBe(60);
      expect(db.worker.readinessProbe).toEqual({ tcpPort: 5432, timeoutSeconds: 3 });
    }
    expect(api?.kind).toBe("service");
    if (api?.kind === "service") {
      expect(api.dependsOn).toEqual([{ name: "db", condition: "ready" }]);
      expect(api.service.scaling.rules?.[0]).toMatchObject({ type: "cpu", thresholdPercent: 70 });
    }
  });

  it("bundles schema-3 storage.s3 declarations and preserves them in opencloud.json", async () => {
    const directory = await temporaryDirectory();
    await writeFile(
      path.join(directory, "opencloud.yaml"),
      `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
frontend:
  container: web
storage:
  s3:
    buckets:
      - uploads
      - exports
    awsEnvironment: true
containers:
  - name: web
    kind: service
    image: registry.example/web:latest
    service:
      startupProbe: { path: /health }
      readinessProbe: { path: /health }
`,
    );
    const bundle = await buildBundle(directory, { platformFrontend: true });
    expect(bundle.manifest.schemaVersion).toBe(3);
    if (bundle.manifest.schemaVersion === 3) {
      expect(bundle.manifest.storage).toEqual({
        s3: {
          enabled: true,
          buckets: ["uploads", "exports"],
          awsEnvironment: true,
        },
      });
    }
    const archived = await readArchivedManifest(directory, bundle.archive);
    expect(archived.storage).toEqual({
      s3: {
        enabled: true,
        buckets: ["uploads", "exports"],
        awsEnvironment: true,
      },
    });
    expect(JSON.parse(serializeBundleManifest(bundle.manifest)).storage).toEqual({
      s3: {
        enabled: true,
        buckets: ["uploads", "exports"],
        awsEnvironment: true,
      },
    });

    const boolDir = await temporaryDirectory();
    await mkdir(path.join(boolDir, "frontend"));
    await writeFile(path.join(boolDir, "frontend", "index.html"), "<!doctype html>");
    for (const flag of [true, false]) {
      await writeFile(
        path.join(boolDir, "opencloud.yaml"),
        `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
frontend:
  directory: frontend
storage:
  s3: ${flag}
`,
      );
      const boolBundle = await buildBundle(boolDir);
      expect(boolBundle.manifest.schemaVersion).toBe(3);
      if (boolBundle.manifest.schemaVersion === 3) {
        expect(boolBundle.manifest.storage).toEqual({ s3: flag });
      }
      expect((await readArchivedManifest(boolDir, boolBundle.archive)).storage).toEqual({
        s3: flag,
      });
      expect(JSON.parse(serializeBundleManifest(boolBundle.manifest)).storage).toEqual({
        s3: flag,
      });
    }
  });

  it("rejects duplicate storage.s3 buckets, AWS env/secret collisions, and legacy schema-2 storage", async () => {
    const dupDir = await temporaryDirectory();
    await mkdir(path.join(dupDir, "frontend"));
    await writeFile(path.join(dupDir, "frontend", "index.html"), "<!doctype html>");
    await writeFile(
      path.join(dupDir, "opencloud.yaml"),
      `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
frontend:
  directory: frontend
storage:
  s3:
    buckets: [uploads, uploads]
`,
    );
    await expect(buildBundle(dupDir)).rejects.toThrow(/Duplicate logical S3 bucket name/);

    const awsDir = await temporaryDirectory();
    await writeFile(
      path.join(awsDir, "opencloud.yaml"),
      `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
frontend:
  container: web
storage:
  s3:
    awsEnvironment: true
containers:
  - name: web
    kind: service
    image: registry.example/web:latest
    env:
      AWS_ACCESS_KEY_ID: custom
    service:
      startupProbe: { path: /health }
      readinessProbe: { path: /health }
`,
    );
    await expect(buildBundle(awsDir, { platformFrontend: true })).rejects.toThrow(
      /conflicts with storage\.s3\.awsEnvironment/,
    );

    const awsSecretDir = await temporaryDirectory();
    await writeFile(
      path.join(awsSecretDir, "opencloud.yaml"),
      `
schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
frontend:
  container: web
secrets:
  EXTERNAL_AWS_SECRET: required
storage:
  s3:
    awsEnvironment: true
containers:
  - name: web
    kind: service
    image: registry.example/web:latest
    secrets:
      AWS_SECRET_ACCESS_KEY: EXTERNAL_AWS_SECRET
    service:
      startupProbe: { path: /health }
      readinessProbe: { path: /health }
`,
    );
    await expect(buildBundle(awsSecretDir, { platformFrontend: true })).rejects.toThrow(
      /Container secret AWS_SECRET_ACCESS_KEY conflicts with storage\.s3\.awsEnvironment/,
    );

    const legacyDir = await temporaryDirectory();
    await mkdir(path.join(legacyDir, "frontend"));
    await writeFile(path.join(legacyDir, "frontend", "index.html"), "<!doctype html>");
    await writeManifest(
      legacyDir,
      `
frontend:
  directory: frontend
storage:
  access: user
`,
    );
    await expect(buildBundle(legacyDir)).rejects.toThrow(
      /Manifest schema 2 replaces storage with files/,
    );

    await writeManifest(
      legacyDir,
      `
frontend:
  directory: frontend
storage:
  s3: true
`,
    );
    await expect(buildBundle(legacyDir)).rejects.toThrow(
      /Manifest schema 2 replaces storage with files/,
    );
  });

  it("defaults container service concurrency to null and allows explicit null or 1..10000", async () => {
    const defaultDir = await temporaryDirectory();
    await writeFile(
      path.join(defaultDir, "opencloud.yaml"),
      `schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
runtime:
  sdk:
    version: 2.9.0
frontend:
  container: web
containers:
  - name: web
    kind: service
    image: registry.example.com/team/web:1
    service:
      startupProbe: { path: /health }
      readinessProbe: { path: /health }
`,
    );
    const defaultBundle = await buildBundle(defaultDir, { platformFrontend: true });
    const defaultArchived = await readArchivedManifest(defaultDir, defaultBundle.archive);
    expect((defaultArchived.containers as Array<{ service: { concurrency: number | null } }>)[0].service.concurrency).toBeNull();

    const explicitDir = await temporaryDirectory();
    await writeFile(
      path.join(explicitDir, "opencloud.yaml"),
      `schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
runtime:
  sdk:
    version: 2.9.0
frontend:
  container: web
containers:
  - name: web
    kind: service
    image: registry.example.com/team/web:1
    service:
      concurrency: 10000
      scaling:
        minInstances: 1
        maxInstances: 3
        rules:
          - type: open_requests
            threshold: 500
      startupProbe: { path: /health }
      readinessProbe: { path: /health }
`,
    );
    const explicitBundle = await buildBundle(explicitDir, { platformFrontend: true });
    const explicitArchived = await readArchivedManifest(explicitDir, explicitBundle.archive);
    const explicitService = (
      explicitArchived.containers as Array<{
        service: { concurrency: number | null; scaling: { rules: Array<{ threshold: number }> } };
      }>
    )[0].service;
    expect(explicitService.concurrency).toBe(10000);
    expect(explicitService.scaling.rules[0].threshold).toBe(500);

    const overflowDir = await temporaryDirectory();
    await writeFile(
      path.join(overflowDir, "opencloud.yaml"),
      `schemaVersion: 3
appId: aeea1c71-72a3-4b1d-a32e-213900735091
runtime:
  sdk:
    version: 2.9.0
frontend:
  container: web
containers:
  - name: web
    kind: service
    image: registry.example.com/team/web:1
    service:
      concurrency: 10001
      startupProbe: { path: /health }
      readinessProbe: { path: /health }
`,
    );
    await expect(buildBundle(overflowDir, { platformFrontend: true })).rejects.toThrow();
  });
});

async function e2eFixture(source?: string): Promise<string> {
  const directory = await temporaryDirectory();
  await mkdir(path.join(directory, "frontend"), { recursive: true });
  await Promise.all([
    writeManifest(
      directory,
      `
frontend:
  directory: frontend
  spa: true
runtime:
  sdk:
    version: 2.0.0
`,
    ),
    writeFile(
      path.join(directory, "frontend/index.html"),
      "<!doctype html><title>Test</title>",
    ),
  ]);
  if (source !== undefined) {
    await mkdir(path.join(directory, "tests"), { recursive: true });
    await writeFile(path.join(directory, OPEN_CLOUD_E2E_TEST_PATH), source);
  }
  return directory;
}

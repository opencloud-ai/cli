import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// The docs build's dependency-free copy must render exactly like this one.
import * as docsCopy from "../../../docs/site/.vitepress/installation-sections.mjs";
import {
  CANONICAL_INSTALLATION_FEATURES,
  renderInstallationSections,
  type InstallationTextFeatures,
} from "./installation-sections.js";

const personal: InstallationTextFeatures = {
  organisations: false,
  clientPlugin: false,
  compute: false,
  computeVolumes: false,
  imageBuilds: false,
  sandbox: false,
};

const source = [
  "Shared start.",
  "<!-- installation: organisations -->",
  "Create or join an organisation.",
  "<!-- /installation -->",
  "   <!-- installation: personal -->",
  "   Build in your own account.",
  "   <!-- /installation -->",
  "<!-- installation: client-plugin -->",
  "Install the plugin.",
  "<!-- /installation -->",
  "<!-- installation: no-client-plugin -->",
  "Add the hosted connector.",
  "<!-- /installation -->",
  "<!-- installation: compute -->",
  "Run container workloads.",
  "<!-- /installation -->",
  "<!-- installation: no-compute -->",
  "Use Functions and queues.",
  "<!-- /installation -->",
  "<!-- installation: image-builds -->",
  "Build custom Dockerfiles on OpenCloud.",
  "<!-- /installation -->",
  "<!-- installation: no-image-builds -->",
  "Push prebuilt images externally.",
  "<!-- /installation -->",
  "<!-- installation: sandbox -->",
  "Open Personal Agent Sandbox.",
  "<!-- /installation -->",
  "<!-- installation: no-sandbox -->",
  "Sign in locally with the CLI.",
  "<!-- /installation -->",
  "Shared end.",
  "",
].join("\n");

describe("renderInstallationSections", () => {
  it("keeps the canonical organisation, plugin, compute, and sandbox blocks without markers", () => {
    expect(
      renderInstallationSections(source, CANONICAL_INSTALLATION_FEATURES),
    ).toBe(
      "Shared start.\nCreate or join an organisation.\nInstall the plugin.\nRun container workloads.\nBuild custom Dockerfiles on OpenCloud.\nOpen Personal Agent Sandbox.\nShared end.\n",
    );
  });

  it("keeps the personal, connector, no-compute, and no-sandbox blocks for a personal brand", () => {
    expect(renderInstallationSections(source, personal)).toBe(
      "Shared start.\n   Build in your own account.\nAdd the hosted connector.\nUse Functions and queues.\nPush prebuilt images externally.\nSign in locally with the CLI.\nShared end.\n",
    );
  });

  it("leaves text without markers unchanged, including CRLF line endings", () => {
    const text = "One\r\nTwo\r\n<!-- a comment -->\r\n";
    expect(renderInstallationSections(text, personal)).toBe(text);
    expect(
      renderInstallationSections(
        "A\r\n<!-- installation: personal -->\r\nB\r\n<!-- /installation -->\r\nC",
        CANONICAL_INSTALLATION_FEATURES,
      ),
    ).toBe("A\r\nC");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: compute-volumes -->\nB\n<!-- /installation -->\n<!-- installation: no-compute-volumes -->\nC\n<!-- /installation -->\nD\n",
        { ...CANONICAL_INSTALLATION_FEATURES, computeVolumes: true },
      ),
    ).toBe("A\nB\nD\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: compute-volumes -->\nB\n<!-- /installation -->\n<!-- installation: no-compute-volumes -->\nC\n<!-- /installation -->\nD\n",
        { ...CANONICAL_INSTALLATION_FEATURES, computeVolumes: false },
      ),
    ).toBe("A\nC\nD\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: compute-volumes -->\nB\n<!-- /installation -->\n<!-- installation: no-compute-volumes -->\nC\n<!-- /installation -->\nD\n",
        personal,
      ),
    ).toBe("A\nD\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: compute-volumes-no-backups -->\nNO_VOL_BACKUPS\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, computeVolumes: true, computeVolumeBackups: false },
      ),
    ).toBe("A\nNO_VOL_BACKUPS\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: compute-volumes-no-backups -->\nNO_VOL_BACKUPS\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, computeVolumes: true, computeVolumeBackups: true },
      ),
    ).toBe("A\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: compute-organisation-billing -->\nPRO_EXTRA\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, compute: true, organisations: true, organisationBilling: true },
      ),
    ).toBe("A\nPRO_EXTRA\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: image-builds -->\nIMG\n<!-- /installation -->\n<!-- installation: no-image-builds -->\nNO_IMG\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, compute: false, imageBuilds: true },
      ),
    ).toBe("A\nNO_IMG\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: organisations-billing -->\nORG_BILL\n<!-- /installation -->\n<!-- installation: no-compute-volume-backups -->\nNO_VB\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, compute: false, organisations: true, organisationBilling: true },
      ),
    ).toBe("A\nORG_BILL\nNO_VB\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: compute-organisation-billing -->\nPRO_EXTRA\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, compute: true, organisations: true, organisationBilling: false },
      ),
    ).toBe("A\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: compute-organisation-billing -->\nPRO_EXTRA\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, compute: true, organisations: false, organisationBilling: true },
      ),
    ).toBe("A\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: organisations-compute -->\nORG_COMPUTE\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, organisations: true, compute: true },
      ),
    ).toBe("A\nORG_COMPUTE\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: organisations-compute -->\nORG_COMPUTE\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, organisations: false, compute: true },
      ),
    ).toBe("A\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: organisations-compute -->\nORG_COMPUTE\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, organisations: true, compute: false },
      ),
    ).toBe("A\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: organisations-sandbox -->\nORG_SANDBOX\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, organisations: true, sandbox: true },
      ),
    ).toBe("A\nORG_SANDBOX\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: organisations-sandbox -->\nORG_SANDBOX\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, organisations: false, sandbox: true },
      ),
    ).toBe("A\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: organisations-sandbox -->\nORG_SANDBOX\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, organisations: true, sandbox: false },
      ),
    ).toBe("A\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: organisations-object-storage-s3 -->\nORG_S3\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, organisations: true, objectStorageS3: true },
      ),
    ).toBe("A\nORG_S3\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: organisations-object-storage-s3 -->\nORG_S3\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, organisations: false, objectStorageS3: true },
      ),
    ).toBe("A\nB\n");
    expect(
      renderInstallationSections(
        "A\n<!-- installation: organisations-object-storage-s3 -->\nORG_S3\n<!-- /installation -->\nB\n",
        { ...CANONICAL_INSTALLATION_FEATURES, organisations: true, objectStorageS3: false },
      ),
    ).toBe("A\nB\n");
  });

  it.each([
    ["<!-- installation: everyone -->\nx\n<!-- /installation -->", /Unknown installation section "everyone" on line 1/],
    ["<!-- installation: constructor -->\nx\n<!-- /installation -->", /Unknown installation section/],
    ["<!-- installation: personal -->\n<!-- installation: organisations -->\n<!-- /installation -->", /opens inside the section from line 1/],
    ["x\n<!-- /installation -->", /line 2 has no opening marker/],
    ["<!-- installation: personal -->\nx", /"personal" from line 1 is never closed/],
  ])("rejects malformed markers: %s", (text, error) => {
    expect(() => renderInstallationSections(text, personal)).toThrow(error);
    expect(() => docsCopy.renderInstallationSections(text, personal)).toThrow(error);
  });

  it("matches the docs build copy on every repository source", () => {
    expect(docsCopy.CANONICAL_INSTALLATION_FEATURES).toEqual(
      CANONICAL_INSTALLATION_FEATURES,
    );
    const docsDir = fileURLToPath(new URL("../../../docs/site", import.meta.url));
    const docFiles: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(fullPath);
        else if (entry.name.endsWith(".md")) docFiles.push(fullPath);
      }
    };
    walk(docsDir);
    expect(docFiles.length).toBeGreaterThan(0);

    const sources = [
      source,
      readFileSync(new URL("../../../SKILL.md", import.meta.url), "utf8"),
      ...docFiles.map((file) => readFileSync(file, "utf8")),
    ];
    for (const text of sources) {
      for (const features of [CANONICAL_INSTALLATION_FEATURES, personal]) {
        const rendered = renderInstallationSections(text, features);
        expect(docsCopy.renderInstallationSections(text, features)).toBe(rendered);
        expect(rendered).not.toMatch(/<!-- \/?installation/);
      }
    }
  });
});

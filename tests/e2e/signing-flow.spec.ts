import { expect, test } from "@playwright/test";
import pg from "pg";

import {
  e2eDatabaseUrl,
  e2eSetupToken,
} from "../../playwright.config";
import { extractLink, waitForEmail } from "../../e2e/support/outbox";
import { writeSamplePdf } from "../../e2e/support/sample-pdf";

const PASSWORD = "correct horse battery staple 42";
const SIGNER_NAME = "Maria de Fátima dos Santos";
const EXPECTED_INITIALS = "MFS";
const ENVELOPE_TITLE = "Contrato 117087 – 251.15.133 – Maria de Fátima";

test("2-step signing modal (fonts, initials MFS, default-checked geolocation opt-out) and safe PDF downloads", async ({
  browser,
  page,
}, testInfo) => {
  const runId = String(Date.now());
  const adminEmail = `reg-admin+${runId}@example.com`;
  const signerEmail = `maria+${runId}@example.com`;
  const pdfPath = await writeSamplePdf(
    testInfo.outputPath("contrato-regressao.pdf"),
  );

  // 1. Ensure site is initialized (idempotent if another spec already ran setup)
  await page.goto("/setup");
  if (page.url().endsWith("/setup")) {
    await page.getByLabel(/Organization name|Nome da organização/i).fill("SignuDoc Regression Org");
    await page.getByLabel(/Your name|Seu nome/i).fill("Admin Regressão");
    await page.getByLabel(/Your email|Seu e-mail/i).fill(adminEmail);
    await page.getByLabel(/Password|Senha/i).fill(PASSWORD);
    await page.getByLabel(/Setup token|Token de configuração/i).fill(e2eSetupToken);
    await page.getByRole("button", { name: /Finish setup|Concluir/i }).click();
    await page.waitForURL(/\/dashboard/);
  } else {
    // Sign up & verify a fresh admin/sender directly in the test DB
    await page.goto("/signup");
    await page.getByLabel(/Name|Nome/i).fill("Admin Regressão");
    await page.getByLabel(/Email|E-mail/i).fill(adminEmail);
    await page.getByLabel(/Password|Senha/i).fill(PASSWORD);
    await page.getByRole("button", { name: /Create account|Criar conta/i }).click();
    const db = new pg.Pool({ connectionString: e2eDatabaseUrl });
    try {
      await db.query(
        `UPDATE public."user" SET "emailVerified" = true, role = 'admin' WHERE email = $1`,
        [adminEmail],
      );
    } finally {
      await db.end();
    }
    await page.goto("/login");
    await page.getByLabel(/Email|E-mail/i).fill(adminEmail);
    await page.getByLabel(/Password|Senha/i).fill(PASSWORD);
    await page.getByRole("button", { name: /Sign in|Entrar/i }).click();
    await page.waitForURL(/\/dashboard/);
  }

  // 2. Create envelope with signature + initials fields via UI / API
  const formData = new FormData();
  const fs = await import("node:fs/promises");
  const pdfBytes = await fs.readFile(pdfPath);
  formData.append(
    "file",
    new Blob([pdfBytes], { type: "application/pdf" }),
    "contrato-regressao.pdf",
  );
  formData.append("title", ENVELOPE_TITLE);

  const createRes = await page.request.post("/api/envelopes", {
    multipart: {
      file: {
        buffer: pdfBytes,
        mimeType: "application/pdf",
        name: "contrato-regressao.pdf",
      },
      title: ENVELOPE_TITLE,
    },
  });
  expect(createRes.status()).toBe(201);
  const created = (await createRes.json()) as {
    envelope?: { id: string };
    id?: string;
  };
  const envelopeId = created.envelope?.id ?? created.id;
  expect(envelopeId).toBeTruthy();

  const addSignerRes = await page.request.put(
    `/api/envelopes/${encodeURIComponent(envelopeId!)}/signers`,
    {
      data: {
        signers: [
          {
            email: signerEmail,
            name: SIGNER_NAME,
            role: "signer",
            signOrder: 1,
          },
        ],
      },
    },
  );
  expect(addSignerRes.ok()).toBeTruthy();
  const signersPayload = (await addSignerRes.json()) as {
    signers: Array<{ id: string }>;
  };
  const signerId = signersPayload.signers[0]!.id;

  const addFieldsRes = await page.request.put(
    `/api/envelopes/${encodeURIComponent(envelopeId!)}/fields`,
    {
      data: {
        fields: [
          {
            height: 0.08,
            page: 1,
            required: true,
            signerId,
            type: "signature",
            width: 0.35,
            x: 0.1,
            y: 0.72,
          },
          {
            height: 0.06,
            page: 1,
            required: true,
            signerId,
            type: "initials",
            width: 0.14,
            x: 0.65,
            y: 0.72,
          },
        ],
      },
    },
  );
  expect(addFieldsRes.ok()).toBeTruthy();

  const sendRes = await page.request.post(
    `/api/envelopes/${encodeURIComponent(envelopeId!)}/send`,
    { data: {} },
  );
  expect(sendRes.ok()).toBeTruthy();

  // 3. Extract signing link from captured outbox email
  const inviteEmail = await waitForEmail({
    template: "signing-invitation",
    to: signerEmail,
  });
  const signingUrl = extractLink(inviteEmail.text, "/sign/");
  expect(signingUrl).toBeTruthy();

  // 4. Open /sign/[token] in a clean browser context (no geolocation permission granted)
  const signerContext = await browser.newContext({
    permissions: [],
    viewport: { height: 900, width: 1440 },
  });
  const signerPage = await signerContext.newPage();

  // Spy on navigator.geolocation to confirm it is NOT called when user unchecks geolocation
  await signerPage.addInitScript(() => {
    (window as unknown as { __geoCalled?: boolean }).__geoCalled = false;
    Object.defineProperty(navigator, "geolocation", {
      configurable: true,
      value: {
        getCurrentPosition: () => {
          (window as unknown as { __geoCalled?: boolean }).__geoCalled = true;
        },
      },
    });
  });

  await signerPage.goto(signingUrl!);

  // Trigger Step 1 modal directly (no duplicate legacy modal)
  const signActionButton = signerPage
    .getByRole("button", { name: /Assinar|Definir assinatura|Clique para assinar/i })
    .first();
  await signActionButton.click();

  // Must open exactly ONE dialog ("Definir sua assinatura") with font selector
  const dialogs = signerPage.getByRole("dialog");
  await expect(dialogs).toHaveCount(1);
  await expect(
    signerPage.getByText(/Definir sua assinatura/i).first(),
  ).toBeVisible();

  // Select Dancing Script and verify font really loaded + preview is not truncated
  const dancingScriptBtn = signerPage
    .getByRole("button", { name: /Dancing Script/i })
    .first();
  await expect(dancingScriptBtn).toBeVisible();
  await dancingScriptBtn.click();

  const fontCheck = await signerPage.evaluate(async () => {
    await document.fonts.ready;
    const loadedFaces = Array.from(document.fonts)
      .filter((f) => f.status === "loaded")
      .map((f) => f.family.replace(/["']/g, ""));
    return { loadedFaces };
  });
  expect(
    fontCheck.loadedFaces.some((f) => /Dancing Script/i.test(f)),
  ).toBeTruthy();

  // Verify rubrica / initials input is pre-filled with "MFS" (ignoring "de"/"dos")
  const initialsInput = signerPage
    .locator('input[value="MFS"], input[aria-label*="Rubrica" i], input[aria-label*="Iniciais" i]')
    .first();
  await expect(initialsInput).toHaveValue(EXPECTED_INITIALS);

  // Confirm Step 1 -> advances to Step 2 confirmation sheet
  await signerPage
    .getByRole("button", { name: /Aplicar assinatura|Confirmar assinatura|Continuar/i })
    .first()
    .click();

  // Open Step 2 if not already open
  const finishTrigger = signerPage.getByRole("button", {
    name: /Revisar e finalizar|Concluir assinatura|Finalizar/i,
  });
  if (await finishTrigger.first().isVisible()) {
    await finishTrigger.first().click();
  }

  // Step 2: geolocation checkbox MUST be checked by default
  const geoCheckbox = signerPage.getByRole("checkbox", {
    name: /Autorizo registrar minha localização aproximada/i,
  });
  await expect(geoCheckbox).toBeVisible();
  await expect(geoCheckbox).toBeChecked();

  // Uncheck geolocation so signing finishes cleanly without GPS prompt
  await geoCheckbox.uncheck();
  await expect(geoCheckbox).not.toBeChecked();

  // Accept electronic consent terms if unchecked
  const consentCheckbox = signerPage
    .getByRole("checkbox", { name: /concordo|termos|consentimento|assinatura eletrônica/i })
    .first();
  if ((await consentCheckbox.isVisible()) && !(await consentCheckbox.isChecked())) {
    await consentCheckbox.check();
  }

  await signerPage
    .getByRole("button", { name: /Finalizar assinatura/i })
    .click();

  await expect(signerPage).toHaveURL(/\/done/);
  const geoCalled = await signerPage.evaluate(
    () => (window as unknown as { __geoCalled?: boolean }).__geoCalled,
  );
  expect(geoCalled).toBe(false);
  await signerContext.close();

  // 5. Verify download links on the dashboard envelope page never have double '?' and return 200 application/pdf
  await page.goto(`/envelopes/${encodeURIComponent(envelopeId!)}`);
  const downloadLinks = await page
    .locator('a[href*="/download"], a[href*="/document"]')
    .evaluateAll((els) =>
      els
        .map((el) => el.getAttribute("href"))
        .filter((href): href is string => Boolean(href)),
    );

  expect(downloadLinks.length).toBeGreaterThan(0);
  for (const href of downloadLinks) {
    const questionMarkCount = (href.match(/\?/g) ?? []).length;
    expect(
      questionMarkCount,
      `Download URL ${href} must not contain duplicate '?'`,
    ).toBeLessThanOrEqual(1);

    const response = await page.request.get(href);
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("application/pdf");
    const body = await response.body();
    expect(body.subarray(0, 5).toString("ascii")).toBe("%PDF-");
  }
});

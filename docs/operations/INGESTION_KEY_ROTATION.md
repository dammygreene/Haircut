# Ingestion key rotation

Scope: the Ed25519 key that signs captured provider responses (`HAIRCUT_EVIDENCE_SIGNING_KEY`) and the
set of public keys that publishing trusts (`HAIRCUT_EVIDENCE_PUBLIC_KEY`, comma-separated). This key is
not the attestation publisher key (`HAIRCUT_PUBLISHER_SECRET_KEY`), which is rotated separately.

## Why rotation needs two steps

Every stored evidence record names the key that signed it. Publishing refuses any record whose key is not
in the trusted set. So retiring a key immediately makes all evidence it signed unpublishable. Evidence
must stay publishable for as long as it may still be attested. Rotation therefore has an overlap window
where both keys are trusted.

Retention rule: keep the outgoing key trusted until every assessment signed with it has either been
attested or is no longer needed. The maximum age of evidence at publish time is
`ATTESTATION_MAX_EVIDENCE_AGE_SECONDS` (default 900 s). A refresh that signs with the old key and then
waits longer than that cannot be published anyway, so the overlap only has to cover the publish window
for those runs, plus any attestation that is still pending.

## Procedure

1. **Generate** a new keypair on an offline or secret-managed machine. Never in the repository or chat.
2. **Add the new public key** to `HAIRCUT_EVIDENCE_PUBLIC_KEY` as `OLD,NEW`. Deploy. Publishing now
   accepts both. Nothing else changes yet.
3. **Switch the signer.** Set `HAIRCUT_EVIDENCE_SIGNING_KEY` to the new secret. Deploy. New refreshes
   sign with the new key. The live collector refuses to start if its signer is not in the trusted list,
   so a mistake stops ingestion instead of producing unpublishable evidence.
4. **Wait out the overlap.** Confirm no assessment signed by the old key is pending attestation
   (query `provider_evidence` for `signing_key = <old>` joined to `attestations` where status is not
   `verified` or `failed`).
5. **Retire the old key.** Set `HAIRCUT_EVIDENCE_PUBLIC_KEY` to the new key only. Deploy. Old evidence is
   now refused with `UNTRUSTED_KEY`. This is intentional.
6. **Record the rotation** in the operations log: date, old and new public keys (public keys only), and
   the deployment identifiers for steps 2, 3 and 5.

## Emergency rotation (suspected compromise)

Do not wait for the overlap. Remove the compromised key from `HAIRCUT_EVIDENCE_PUBLIC_KEY` at once. Then:

- Assessments signed by the compromised key are no longer publishable. Existing attestations are not
  revoked (Memo is append-only). Record them as compromised in the operations log, and re-run refreshes
  under the new key for any assessment that must still be published.
- Treat any evidence signed by that key after the suspected compromise time as untrusted, even if it
  still verifies, because a key holder can sign arbitrary bytes.

## What this does not protect against

The provenance check proves a record was signed by a trusted ingestion key. It does not prove the
provider sent the bytes. Provider identity relies on the TLS connection to the allowed host. Protect the
signing secret as a production credential: no developer machines, no logs, no client bundle.

## Checks before each step

- `npm test` passes, including the rotation tests in `tests/server/provenance.test.ts`.
- `npm run build` passes.
- The live collector starts with the new signer (a startup error here means the trusted list is wrong).

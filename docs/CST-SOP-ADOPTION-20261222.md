# CST SOP DEV v1.2.2 adoption — 22 Dec 2026

Owner authorized documentation adoption independent of runtime binding. Canonical policy: https://github.com/Travelintrips/Core-AI-Foundation/blob/ba367396384838cf99d226d2b68236f690011170/CST-GLOBAL-DEVELOPMENT-SOP.md (blob 9cff9dc9aabb9328815904d76ec87371412d537b).

Status: documentation policy published, not runtime deployment. Source-only Core policy branch; no deploy workflow triggered. Binding #2041 remains separate; Final ACK runtime not claimed. No worker, dispatch, B001-06, active DB or PROD changes.

| Project | PR | Candidate HEAD | Candidate CI | Doc adoption |
| --- | --- | --- | --- | --- |
| BizPortal | bizportal/bizportal-app#430 | 85b776fade415471a4a1f8eb572ee328e257df2b | 51053090064 success | POLICY-ONLY branch `policy/cst-dev-sop-v1.2.2-20261222` at 85b776fade415471a4a1f8eb572ee328e257df2b; no push workflow triggered; HOLD merge: DEV external Hostinger auto-deploy risk not verified |
| Customer Portal | Travelintrips/CST-CUSTOMER-PORTAL#289 | 570557975ac5b25830333198101b62fa681bd925 | 51053072962 success | POLICY-ONLY branch `policy/cst-dev-sop-v1.2.2-20261222` at 570557975ac5b25830333198101b62fa681bd925; no push workflow triggered; HOLD merge: active Customer Portal DEV deployment timer |
| Fleet | Travelintrips/Fleet-Intelligence#139 | 3830f19b7e6971af4bd78b1a0d3b2c4a030a7194 | 51053103603 success | MERGED 1e65311ca06c60e3495ddfe005ed9438d9ac8e3a; exact file readback PASS; merge CI no push workflow triggered |
| Tenant POS | divarestorxr-dev/Tenant-POS#92 | 282c3056a052f5b51582373c46b744b549b0661c | 51053083992 success, 51053083863 success | MERGED 3a3d1f996b6ffa6d18a102da9cec916d22630f1a; exact file readback PASS; merge CI 51053930434 success |
| WA Gateway | Travelintrips/Travelintrips-CST-WA-GATEWAY#142 | 63c9f94bca21c24c17065fe8d220e8e971601a8e | 51053078684 success | MERGED 525b14431edf7ec25e8e8b020357d98efc620ac3; exact file readback PASS; merge CI 51053948377 success |
| Sport | Travelintrips/Sport-Center-Admin#962 | 573d309080766a1e728d8be9bf366e62d4110eac | 51053094279 success | MERGED e1728f82c16738ae64eeb3f75fe9122df36c30f6; exact file readback PASS; merge CI 51054025181 success (21/21; no DEV migration workflow) |

AI Task repo documentation record only: live AI Task DEV UI inaccessible from permitted browser, app record not yet verified. No task created that may send notification/dispatch. Maintain user-authorized SOP_READ procedure via approved existing administrative task/checkpoint when available; do not touch B001-06. No requirement for new binding just to read SOP.

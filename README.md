# MedVerify

A doctor credential screening prototype for India. The public preview offers a fictional registry search and printable sample receipts. It does not grant clinical access or confirm anyone’s medical licence. For official registration information use the [National Medical Register](https://nmr.nmc.org.in/search-doctor).

## Run locally

Use Node.js 24 and Python 3.11. Run these commands in the project directory.

    npm ci
    npx prisma db push
    npm run face:setup
    npm run dev

Open http://localhost:3000. Use fictional documents only. Local test codes appear in the terminal in demo mode. Configure an active Windows Defender or ClamAV scanner for document processing. The local setup uses SQLite. Keep credentials, uploads and local data outside source control.

## Tests

    npm run check
    npm run build
    npm run test:flow

The flow test uses a temporary database and fictional inputs. A camera assessment is one signal in a review, never proof of licensure.

## Public preview

    npm run preview:build

Serve preview-dist as a static website. The preview uses the same dashboard, lookup and PDF components as the application. It has no applicant database, email sender or upload endpoint. Deploy only this directory to a static host.

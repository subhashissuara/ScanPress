# ScanPress

A web application that converts one or multiple digital PDFs into flattened, non-copyable PDFs with a realistic printed-and-scanned appearance—entirely locally in the browser.

## Features

- **100% Client-Side Processing**: PDFs never leave your device. Pages are rasterized via `pdfjs-dist`, processed into realistic printed-and-scanned images, and rebuilt into fresh image-only PDFs via `pdf-lib`.
- **Single & Multi-PDF Batch Conversion**: Add one or many PDFs via drag-and-drop or file picker. Single files download directly as `.pdf`; multi-file batches export as a single `.zip` archive alongside individual file downloads.
- **Focused Controls**: Adjust only **Resolution (DPI)** and **Image Quality** for compact, email-ready scanned PDFs with live Scanned / Split Compare preview and real measured output size estimates.
- **Installable Desktop App**: Includes a Web App Manifest so it can be installed as a standalone desktop window on macOS, Windows, and Linux.

## Deploying to GitHub Pages

This repository includes an automated GitHub Actions workflow (`.github/workflows/deploy.yml`) and uses relative Vite asset paths (`base: './'`) so it works out of the box on any GitHub Pages URL (`https://<username>.github.io/<repo>/` or a custom domain).

1. Push this repository to GitHub (default branch `main`).
2. In your GitHub repository, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, select **GitHub Actions**.
4. Push a commit to `main` (or manually run the **Deploy ScanPress to GitHub Pages** workflow from the **Actions** tab). Your site will publish automatically.

## Local Development

```bash
npm install
npm run dev
```

To create a production build locally:

```bash
npm run build
npm run preview
```

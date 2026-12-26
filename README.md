# ScanPress

A web application that converts one or multiple digital PDFs into flattened, non-copyable PDFs with a realistic printed-and-scanned appearance—entirely locally in the browser.

## Features

- **100% Client-Side Processing**: Files never leave your device. Non-PDF documents are converted to PDF locally, rasterized via `pdfjs-dist`, processed into crisp neutral-white printed-and-scanned images, and rebuilt into fresh image-only PDFs via `pdf-lib`.
- **Broad Format Support**: Accepts **PDF**, **Word (`.doc`, `.docx`, `.docm`)**, **RTF**, **OpenDocument (`.odt`)**, **PowerPoint (`.pptx`)**, **Spreadsheets (`.xlsx`, `.xls`, `.ods`, `.csv`, `.tsv`)**, **Images (`.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.bmp`, `.svg`, `.avif`)**, **HTML**, **Markdown**, and **Plain Text (`.txt`, `.log`, `.json`, `.xml`)**.
- **Single & Multi-File Batch Conversion with Custom Naming**: Add one or many files via drag-and-drop or file picker. Output files keep their original base name by default (no `_scanned` suffix), and you can rename any individual PDF or the batch `.zip` archive before downloading.
- **Focused Controls**: Adjust only **Resolution (DPI)** and **Image Quality** for compact, email-ready scanned PDFs with live Scanned / Split Compare preview and real measured output size estimates.
- **Installable Desktop App**: Includes a Web App Manifest and service worker so it can be installed as a standalone offline desktop window on macOS, Windows, and Linux.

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

# Live V1 portfolio fixes

The current public domain still serves the V1 static lab-themed pages. The
repository's default successor build is a different design. This patch updates
only the existing V1 public files; it does not switch the deployed design,
rebuild the archive, edit the successor, or upload anything.

- The home page introduces Kaz and leads to two pieces of evidence. The existing
  interface experiments are still available in the collapsed Site lab.
- Projects distinguishes published evidence from learning ideas. Template links
  that pointed back to the hub are removed only from matching unfinished pages.
- About exposes the existing public GitHub profile without publishing an email
  address or implying there is a contact form. Start Here uses descriptive labels.
- The existing search indexes the public C# case study, and the on-page outline
  excludes hidden and collapsed experimental controls.

Use the current V1 public directory, not the audit export or the successor
build. From this repository:

    python scripts/patch_live_portfolio.py --source "<V1-public-root>" --output "<new-overlay-folder>"
    node scripts/test-live-portfolio-overlay.cjs "<V1-public-root>" "<new-overlay-folder>"

The JavaScript check uses the repository's existing jsdom 26.1.0 test dependency.
Set NODE_PATH to the path of the installed node_modules folder if needed. The
fixture loads actual site JS and JSON from the supplied directories with external
network calls disabled. This tests behaviour, not visual viewports or Lighthouse.

The output contains only files to replace, not a complete site. The adjacent
manifest records the original and candidate hashes. Before any upload, confirm
the host still matches the V1 baseline and back up the affected host files.
Upload only the overlay to the existing document root, keeping the paths intact.
Roll back by restoring the backed-up files, not by deleting directories. Verify
the live home, both project evidence links, contact section and search after
upload. A source commit or a staged overlay is not a live deployment.

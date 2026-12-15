# Contributing to Switchboard

Thank you for your interest in contributing to Switchboard, a fork of [Agent Flow](https://github.com/patoles/agent-flow) by Simon Patole. This document provides guidelines for contributing to the project.

## Contributor License Agreement (CLA)

Before your first contribution can be merged, you must sign the [Contributor License Agreement](CLA.md). When you open your first pull request, the CLA Assistant bot will guide you through the process. You only need to sign once.

## How to Contribute

### Reporting Bugs

- Open an issue describing the bug, including steps to reproduce
- Include your environment details (OS, VS Code version, Node version)

### Suggesting Features

- Open an issue describing the feature and its use case
- Explain why this feature would be valuable to the project

### Submitting Code

1. Fork the repository
2. Create a feature branch from `main` (`git checkout -b feature/my-feature`)
3. Make your changes
4. Test your changes thoroughly
5. Commit with clear, descriptive messages
6. Push to your fork and open a pull request against `main`

### Pull Request Guidelines

- Keep pull requests focused: one feature or fix per PR
- Provide a clear description of what the PR does and why
- Reference any related issues
- Ensure existing functionality is not broken
- A new page, button or setting gets a step in `web/lib/guide.ts`, the in-app guide and Help list; `web/lib/guide.test.ts` fails for a page with no step

## Code of Conduct

Be respectful and constructive in all interactions. We are committed to providing a welcoming and inclusive experience for everyone.

## License

By contributing to Switchboard, you agree that your contributions will be licensed under the [Apache License 2.0](LICENSE), subject to the terms of the [CLA](CLA.md).

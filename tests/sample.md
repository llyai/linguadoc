---
title: "Getting Started with Nimbus"
author: Jane Doe
date: 2024-05-01
tags: [guide, setup]
description: A quick guide to installing and configuring Nimbus.
---

# Getting Started with Nimbus

Nimbus is a **lightweight** framework for building *fast* web services. It ships with `nimbus-cli`, a powerful command-line tool. Visit https://nimbus.dev for more information, or read the [official documentation](https://nimbus.dev/docs "Docs") before you begin.

> **Note:** This guide assumes you have Node.js 18+ installed.
> Older versions are ~~supported~~ no longer supported.

## Table of Contents

1. [Installation](#installation)
2. [Configuration](#configuration)
3. [Usage examples][usage]

## Installation

Run the following command in your terminal:

```bash
npm install -g nimbus-cli
nimbus init my-app
```

After installation, you should see a confirmation message.  
If not, please check your `PATH` variable.

- [x] Install the CLI
- [ ] Create your first project
    - Nested item with **bold text** and a link to <https://github.com/nimbus>
* Another bullet using an asterisk
+ And one using a plus

### Configuration

| Option | Type | Description |
|:-------|:----:|------------:|
| `port` | number | The port the server listens on |
| `debug` | boolean | Enables **verbose** logging \| extra output |

Indented code block:

    const app = nimbus();
    app.listen(3000);

The formula $E = mc^2$ costs $5 and is described below:

$$
\int_0^1 x^2 \, dx = \frac{1}{3}
$$

<div align="center">
  <img src="logo.png" alt="Nimbus logo" width="120">
  <p>Made with love by the Nimbus team</p>
</div>

<!-- This comment should never be translated -->

Here is an image: ![Architecture diagram](images/arch.png) and a footnote[^1].

Setext Heading
==============

---

Use snake_case names like `my_variable` and escape characters such as \*literal asterisks\* & HTML entities &copy; 2024.

[^1]: This is the footnote text.

[usage]: https://nimbus.dev/usage

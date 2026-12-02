<h1 align="center">nx-route</h1>

<p align="center">A local proxy for Nintendo Switch downloads and service filtering.</p>

[![License][license-src]][license-href]

- <samp><b>🚀 Download acceleration</b></samp> - Forward downloads through your local Clash proxy.
- <samp><b>🛡️ Block Nintendo services</b></samp> - Filter known Nintendo services while preserving connection tests.
- <samp><b>🚫 Block system updates</b></samp> - Filter known system-update services while keeping other services available.

## Usage

Run `nx-route` in your terminal:

```sh
nx-route
```

Select a mode, then enter the displayed server address and port in your Switch's Wi-Fi proxy settings.

```text
┌  nx-route
│
◆  Mode
│  ○ Download acceleration
│  ○ Block Nintendo services
│  ● Block known system updates
```

Your computer and Switch need to be on the same local network. When several networks are available, select the one shared with your Switch. Your last selection is remembered.

### Download acceleration

Start Clash on your computer and select **Download acceleration**. nx-route detects its local HTTP or Mixed port. If detection fails, enter the port shown in Clash settings.

```text
◇  Could not detect a local Clash proxy
│
◆  Proxy port
│  7890
```

The connection is checked before the proxy starts. If Clash becomes unavailable, forwarded requests fail until it is available again. Download speeds depend on your proxy and connection.

### Block Nintendo services

Blocks known Nintendo domains and dedicated service endpoints, including the eShop, Nintendo downloads and Zelda Notes. Connection checks and speed tests remain available. Other requests use your normal connection.

### Block system updates

Blocks known system-update services for Switch and Switch 2. Other requests, including game downloads, use your normal connection.

> [!IMPORTANT]
> Filtering applies to requests that your Switch sends through this proxy. Coverage of direct connections and other paths is unverified. This cannot guarantee preservation of a firmware version or bypass a service's minimum system-version requirement.

### Switch connection

Once started, nx-route shows the settings to enter on your Switch:

```text
Switch Wi-Fi proxy settings

Server   192.168.1.20
Port     8787
```

The address above is an example. Use the address displayed by nx-route. If the default port is occupied, an available port is selected automatically.

Keep nx-route running while using the proxy. Press **Ctrl+C** to stop. To reconnect without the proxy later, turn off the proxy setting on your Switch.

## Acknowledgements

Service lists are based on [NintendoClients](https://github.com/kinnay/NintendoClients/wiki/Server-List) and the domain research in [OpenWrt Nintendo Guard](https://github.com/puppywang/openwrt-nintendo-guard/blob/main/docs/nintendo-services.md).

## License

[MIT](./LICENSE.md) License © [jinghaihan](https://github.com/jinghaihan)

[license-src]: https://img.shields.io/badge/license-MIT-blue.svg?style=flat&colorA=080f12&colorB=1fa669
[license-href]: ./LICENSE.md

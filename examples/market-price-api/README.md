# Market Price API Example

## Unpaid request

```sh
curl -i 'http://127.0.0.1:4003/api/v1/market-prices?product=tomatoes&location=lagos'
```

## Run the autonomous flow

```sh
node apps/demo-agent/src/cli.js --query='Find an API that provides tomato prices in Lagos.' --product=tomatoes --location=lagos
```

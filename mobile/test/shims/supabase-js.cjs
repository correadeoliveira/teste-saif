const { rpc } = require("../state.cjs");

function createClient() {
    return {
        rpc(name, args) {
            const request = Promise.resolve(rpc(name, args));
            request.abortSignal = () => request;
            return request;
        },
    };
}

module.exports = { createClient };

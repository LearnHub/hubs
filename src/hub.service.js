// Duplicated as avnsw.js and hubs.service.js

// Seeded as on the headsets, so requests made before the first download (including after every
// worker restart, which wipes these globals) still avoid CloudFront. Once a download succeeds the
// server is authoritative, including an empty list, which is how the mirror is turned off centrally.
var altServers = [
    { type: 2, clientName: "Bunny CDN", clientId: "BunnyCDN", hosts: [ "bny.avnfs.com" ] },
]
var nextCheckTimestamp = undefined

// How long a host stays out of the rotation after it fails (the headsets use the same figure)
const DemotionMs = 10 * 60_000

const avnfsStats = {
    hosts: [ "avnfs.com" ],
    fetchCount: 0,
}
const info = {
    scope: "",
    activated: new Date(),
    servers: {
        "AVNFS": avnfsStats
    },
    // Host -> time (ms) it comes back into the rotation
    demotedUntil: {},
}

function isDemoted(host) {
    const until = info.demotedUntil[host]
    return until !== undefined && until > Date.now()
}

// Report info statistics to all clients
async function reportInfo() {
    const allClients = await self.clients.matchAll()
    for(let client of allClients) {
        client.postMessage({ info, altServers })                    
    }
}

async function checkAltServers() {
    const now = Date.now()
    if (!nextCheckTimestamp || now > nextCheckTimestamp ) {
        // Retry a failed download after 5 minutes; only a successful one moves this to 60 minutes
        nextCheckTimestamp = now + 5 * 60_000
        try {
            const AltServerEndpoint = self.location.hostname === "gb.eduverse.com"
                ? "https://rest-alpha.avncloud.com/v1/avnfs/altservers"
                : "https://rest.avncloud.com/v1/avnfs/altservers"        
            console.log(`AVNSW: Downloading altservers from '${AltServerEndpoint}'...`)
            const response = await fetch(AltServerEndpoint)
            if (response.ok) {
                const newAltServers = await response.json()
                console.log("AVNSW: New altservers downloaded", newAltServers)
                altServers = newAltServers
                nextCheckTimestamp = now + 60 * 60_000
                await reportInfo()
            } else {
                console.error(`AVNSW: Error getting altservers: '${response.statusText} (${response.status})`)
            }
        } catch (e) {
            console.error(`AVNSW: Exception getting altservers`, e)
        }
    }
}

self.addEventListener("fetch", (event) => {
    // Intercept only AVNFS GET methods
    if (!event.request.url.startsWith("https://avnfs.com") || event.request.method !== "GET") {
        return
    }
    // Best effort download is asynchronous to avoid blocking
    checkAltServers()
    if (!altServers) {
        return
    }
    // Override the response
    event.respondWith(
        (async () => {
            // For every alt server
            for (let altServer of altServers) {
                // Check there is a info record for this client
                let altServerStats = info.servers[altServer.clientId]
                if(!altServerStats) {
                    altServerStats = {
                        serverType: altServer.type,
                        fetchCount: 0,
                        latencyTotal: 0,
                        errorCount: 0,
                        // errorTime: null,
                        // errorMessage: null,
                        // errorUrl: null,
                    }
                    info.servers[altServer.clientId] = altServerStats
                }
                // For every host on the alt server that isn't cooling down after a failure
                for (let host of altServer.hosts) {
                    if (isDemoted(host)) {
                        continue
                    }
                    let altServerFailed = false
                    const altUrl = event.request.url.replace("avnfs.com", host)
                    try {
                        const start = Date.now()
                        // Forward the Range header: without it media gets a full 200 and the browser treats it as unseekable
                        const headers = {}
                        const range = event.request.headers.get("Range")
                        if (range) {
                            headers["Range"] = range
                        }
                        const altResponse = await fetch(altUrl, { headers, signal: event.request.signal, keepalive: event.request.keepalive } )
                        if (altResponse.ok) {
                            // console.debug(`AVNSW: AltServer cache hit for ${altUrl}`)
                            altServerStats.fetchCount++
                            altServerStats.latencyTotal += Date.now() - start
                            return altResponse
                        } else {
                            console.error(`AVNSW: Error getting cache for '${altUrl}': '${altResponse.statusText}' (${altResponse.status})`)
                            altServerStats.errorCount++
                            altServerStats.errorMessage = `${altResponse.statusText} (${altResponse.status})`
                            altServerStats.errorUrl = event.request.url
                            altServerStats.errorTime = new Date()
                            altServerFailed = true
                        }
                    } catch (e) {
                        // Only count it against the host if the page didn't cancel the request (e.g. a media seek)
                        if (!event.request.signal.aborted) {
                            console.error(`AVNSW: Exception getting cache for '${altUrl}'`, e)
                            ++altServerStats.errorCount
                            altServerStats.errorMessage = e.toString()
                            altServerStats.errorUrl = event.request.url
                            altServerStats.errorTime = new Date()
                            altServerFailed = true
                        }
                    }
                    // Take the host out of the rotation for a while, then try it again
                    if(altServerFailed) {
                        info.demotedUntil[host] = Date.now() + DemotionMs
                        console.warn(`AVNSW: Alt server '${host}' demoted for ${DemotionMs / 60_000} minutes`)
                        // Update client info so it isn't working from a stale host list (but don't block)
                        reportInfo()
                    }
                }
            }
            avnfsStats.fetchCount++
            // Revert to the default behaviour
            return fetch(event.request)
        })(),
    )
})

self.addEventListener("install", (event) => {
    console.log("AVNSW: Installed", event)
    self.skipWaiting()
})

self.addEventListener("activate", (event) => {
    console.log("AVNSW: Activated")
    event.waitUntil(clients.claim())
    info.scope = self.registration.scope
    info.activated = new Date()
})

self.addEventListener("message", (event) => {
    console.log("AVNSW: Message", event.data)
    // The only message currently is a request for an info update
    reportInfo()
})
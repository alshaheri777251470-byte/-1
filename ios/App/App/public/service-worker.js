/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-7b16fee0'], (function (workbox) { 'use strict';

  self.addEventListener('message', event => {
    if (event.data && event.data.type === 'SKIP_WAITING') {
      self.skipWaiting();
    }
  });

  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "73b8579ba62644b31b04477eee9dece6"
  }, {
    "url": "pwa-512x512.png",
    "revision": "dc64e3df939cf83035276c929bf0a5e0"
  }, {
    "url": "pwa-192x192.png",
    "revision": "949875c41ea436c4b217da2190280f65"
  }, {
    "url": "manifest.webmanifest",
    "revision": "b56bf8052fd5ec446709aaf9d904af4c"
  }, {
    "url": "index.html",
    "revision": "bbe67b4428ba64cf3122b27956c58b7f"
  }, {
    "url": "icon.svg",
    "revision": "de394679499930a069b32f4dfcded5d1"
  }, {
    "url": "favicon.ico",
    "revision": "a11b40b57157e88710ecf00a4e1ee2ef"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "c7752dfd3c19855f0e56f84d7fe6fda7"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/web-DI58iWfm.js",
    "revision": null
  }, {
    "url": "assets/web-CumF5RAt.js",
    "revision": null
  }, {
    "url": "assets/useDraftAutoSave-CbvUlQV0.js",
    "revision": null
  }, {
    "url": "assets/plus-BsIZQjh2.js",
    "revision": null
  }, {
    "url": "assets/pen-line-JqbmWLwT.js",
    "revision": null
  }, {
    "url": "assets/index-VrqX9PsH.js",
    "revision": null
  }, {
    "url": "assets/index-PPnkyXsw.css",
    "revision": null
  }, {
    "url": "assets/image-D-gb5z-S.js",
    "revision": null
  }, {
    "url": "assets/folder-open-5GbqxxUu.js",
    "revision": null
  }, {
    "url": "assets/file-text-DUKVuxKi.js",
    "revision": null
  }, {
    "url": "assets/eye-DiujSZKG.js",
    "revision": null
  }, {
    "url": "assets/external-link-BWJjtVic.js",
    "revision": null
  }, {
    "url": "assets/copy-DsAKgHPE.js",
    "revision": null
  }, {
    "url": "assets/VillageDossierModal-spkq6V3I.js",
    "revision": null
  }, {
    "url": "assets/UnitsCenterView-mIhI06EZ.js",
    "revision": null
  }, {
    "url": "assets/ReportsAndKPIsView-CUTbZHpm.js",
    "revision": null
  }, {
    "url": "assets/OperationsViews-CkvDbZVo.js",
    "revision": null
  }, {
    "url": "assets/MapsView-BI_NE-aO.js",
    "revision": null
  }, {
    "url": "assets/DashboardView-nDfq0jcx.js",
    "revision": null
  }, {
    "url": "assets/CustomAndCatalogView-7O74auQV.js",
    "revision": null
  }, {
    "url": "assets/CoreModulesViews-1S0ph24H.js",
    "revision": null
  }, {
    "url": "assets/BuilderAndSettingsView-BkxiBqA2.js",
    "revision": null
  }, {
    "url": "assets/ArchiveAndLogsView-DhwWPAcN.js",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "c7752dfd3c19855f0e56f84d7fe6fda7"
  }, {
    "url": "icon.svg",
    "revision": "de394679499930a069b32f4dfcded5d1"
  }, {
    "url": "pwa-192x192.png",
    "revision": "949875c41ea436c4b217da2190280f65"
  }, {
    "url": "pwa-512x512.png",
    "revision": "dc64e3df939cf83035276c929bf0a5e0"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "73b8579ba62644b31b04477eee9dece6"
  }, {
    "url": "manifest.webmanifest",
    "revision": "b56bf8052fd5ec446709aaf9d904af4c"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("/index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));

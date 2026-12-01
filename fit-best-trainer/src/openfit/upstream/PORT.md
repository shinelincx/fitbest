# OpenGym / OpenFit port

The OpenFit checkout at `50ab7f24e3c4ee70e7f26b3beb426f571e03414b` supplied the training pages, supporting openGym code, and generated exercise data. The original project is `DuarteSantos8/openGym`. The port was adapted for Fitbest on 2026-11-30. Original notices and the applicable license are alongside this file.

Fitbest adds its own page entry, navigation, account identity, private media transport and document synchronization. The upstream `useStore` defaults and draft helper were moved to `default-state.js`. Fitbest replaces the store adapter and adapts timer keys, media stores, media synchronization and caching, the mobile flag, and the route used to share routines. Exercise IDs and plan and routine file formats follow the upstream version. Gym visual media is delivered under the separate permissions for Fitbest and is outside the code license.

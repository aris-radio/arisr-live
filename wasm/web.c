/* SPDX-License-Identifier: GPL-2.0-or-later
 * The few functions the page needs on top of arisr_sim.h */
#include <string.h>
#include "arisr_region.h"
#include "arisr_sim.h"

static uint8_t buf[2048];
static int plain_at, plain_len, plain_err;

uint8_t *web_buf(void) { return buf; }

/* Opens the chunk in web_buf() with the key of one of the networks of a node. Returns the ARISR_ERR. */
int web_open(int node, int net, int len)
{
    arisr_frame_t f;
    arisr_node_t *n = sim_node(node);
    plain_at = plain_len = 0;
    if (net < 0 || net >= n->cfg.n_nets || len < 0 || len > ARISR_MTU) return (int)kARISR_ERR_INVALID_ARGUMENT;
    plain_err = (int)arisr_frame_decode(&n->nets[net], buf, (size_t)len, &f);
    if (plain_err == (int)kARISR_OK && f.payload) { plain_at = (int)(f.payload - buf); plain_len = f.len; }
    return plain_err;
}
int web_plain_at(void) { return plain_at; }
int web_plain_len(void) { return plain_len; }
int web_airtime_ms(int sf, int region, int len) { const arisr_region_t *r = arisr_region((uint8_t)region); return (int)((sf ? arisr_airtime_us((uint8_t)sf, r->bw_hz, r->cr, (uint16_t)len) : arisr_phy_fsk50.airtime_us((uint16_t)len)) / 1000); }

import React from 'react';
import {render,screen,fireEvent} from '@testing-library/react';
import SourceRecords from './SourceRecords';
const mockRpc=jest.fn();
jest.mock('@/utils/supabase/client',()=>({createClient:()=>({rpc:mockRpc})}));
test('sends the original version and waits for the server before marking a match',async()=>{
 const load=jest.fn().mockResolvedValueOnce({ok:true,data:{items:[{source_id:'one',order_folio:'T-001',gross:100,day:'2027-01-01',billing_status:'pending',version:'v'}],next_cursor:null}});
 mockRpc.mockResolvedValueOnce({data:{persisted:true,status:'external_invoiced',external_folio:'EXT-001',external_amount:100,external_date:'2027-01-01',revision:1}});
 const changed=jest.fn();
 render(<SourceRecords load={load} history={[]} onChange={changed}/>);
 fireEvent.click(await screen.findByText('Cotejar externo'));
 fireEvent.change(screen.getByLabelText('Folio externo'),{target:{value:'EXT-001'}});
 fireEvent.click(screen.getByText('Confirmar cotejo externo'));
 await screen.findByText(/Cotejo externo registrado/);
 expect(mockRpc).toHaveBeenCalledWith('lab_source_record',expect.objectContaining({p_kind:'pos',p_version:'v',p_id:'one',p_revision:0}));
 expect(changed).toHaveBeenCalled();
 expect(screen.queryByText('Editar cotejo')).toBeNull();
});

import {render,screen,fireEvent} from '@testing-library/react';
import {createClient} from '@/utils/supabase/client';
import PedimentosConsulta from './PedimentosConsulta';
jest.mock('@/utils/supabase/client',()=>({createClient:jest.fn()}));
test('consulta paginada, busca también fuera de la página y no ofrece escrituras',async()=>{
 const rpc=jest.fn().mockResolvedValue({data:{total:51,received:102,snapshot:'v1',items:Array.from({length:51},(_,i)=>({
   id:String(i+100),reception_id:'r',sku:'SKU'+i,operation_number:'Op'+i,qty:2,pedimento_number:'26 16 0000 0000001',reception_date:'2026-01-01'
 }))}});
 createClient.mockReturnValue({rpc});
 render(<PedimentosConsulta canCapture/>);
 await screen.findByText(/Página 1 de 2/);
 expect(screen.queryByText('SKU9')).toBeNull();
 fireEvent.change(screen.getByRole('searchbox'),{target:{value:'SKU9'}});
 expect(screen.getByText('SKU9')).toBeTruthy();
 expect(screen.queryByText(/activar|guardar/i)).toBeNull();
 expect(rpc.mock.calls.every(([name])=>name==='customs_inquiry_page')).toBe(true);
});

test('apertura TEST consulta saldo sin mezclar unidades y conserva revisión entre páginas',async()=>{
 const rpc=jest.fn().mockResolvedValue({data:{rev:7,active:true,cutoff:'2027-01-01T05:59:59Z',items:[],totals:['SET','PZA'].map(unit=>({unit,available:12,reserved:0,billed:0,pools:1})),next_cursor:50}});
 createClient.mockReturnValue({rpc});
 render(<PedimentosConsulta canCapture startWithReconciliation/>);
 fireEvent.click(screen.getByText('Apertura TEST'));
 await screen.findByText('12 PZA disponibles');
 expect(screen.getByText('12 SET disponibles')).toBeTruthy();
 fireEvent.click(screen.getByText('Siguiente'));
 expect(rpc).toHaveBeenLastCalledWith('customs_read',{p_limit:50,p_after:50,p_rev:7});
 await screen.findByText('12 SET disponibles');
});
